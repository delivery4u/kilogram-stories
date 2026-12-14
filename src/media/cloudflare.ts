import type { MediaConfig } from './config';
import { validDimensions, type MediaDimensions } from './dimensions';

type Provider='images'|'stream';
type JsonObject=Record<string,unknown>;
function object(v:unknown):v is JsonObject {return !!v && typeof v==='object' && !Array.isArray(v);}
export class CloudflareError extends Error {
  constructor(public readonly provider:Provider,public readonly status:number,public readonly reason:string,public readonly codes:number[]=[]){
    super('Cloudflare '+provider+' '+reason+' (HTTP '+status+')'+(codes.length?' codes='+codes.join(','):''));
  }
}
export class CloudflareMediaClient {
  constructor(private readonly config:MediaConfig,private readonly request:typeof fetch=fetch){}
  private async get(provider:Provider,path:string,method='GET',body?:FormData|string):Promise<unknown>{
    const token=provider==='images'?this.config.imagesToken:this.config.streamToken;
    let response:Response;
    try {
      response=await this.request('https://api.cloudflare.com/client/v4/accounts/'+this.config.accountId+path,{
        method,body,headers:{Authorization:'Bearer '+token,Accept:'application/json',...(typeof body==='string'?{'Content-Type':'application/json'}:{})},redirect:'error',signal:AbortSignal.timeout(10000)
      });
    } catch {throw new CloudflareError(provider,0,'transport failure');}
    if(method==='DELETE' && response.status===204)return null;
    let data:unknown;
    try{
      const reader=response.body?.getReader();
      if(!reader){if(method==='DELETE'&&response.status===200)return null;throw Error();}
      const parts:Uint8Array[]=[];let total=0;
      try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>1048576){await reader.cancel();throw Error();}parts.push(value);}}
      finally{reader.releaseLock();}
      const raw=Buffer.concat(parts).toString('utf8');
      // Stream DELETE can return HTTP 200 with an empty body; other methods still require JSON.
      if(method==='DELETE'&&response.status===200&&raw.trim()==='')return null;
      data=JSON.parse(raw);
    }catch{throw new CloudflareError(provider,response.status,response.ok?'invalid response':'request rejected');}
    const codes=object(data)&&Array.isArray(data.errors)?data.errors.filter(object).map(e=>e.code).filter((v):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=999999).slice(0,8):[];
    if(!response.ok)throw new CloudflareError(provider,response.status,'request rejected',codes);
    if(!object(data)||data.success!==true||!('result' in data)) throw new CloudflareError(provider,response.status,'API failure',codes);
    return data.result;
  }
  async createUpload(kind:'IMAGE'|'VIDEO',expiresAt:Date){
    const provider=kind==='IMAGE'?'images':'stream';
    let result:unknown;
    if(kind==='IMAGE'){
      const form=new FormData();
      form.set('requireSignedURLs','true');
      form.set('expiry',expiresAt.toISOString());
      result=await this.get(provider,'/images/v2/direct_upload','POST',form);
    }else{
      result=await this.get(provider,'/stream/direct_upload','POST',JSON.stringify({requireSignedURLs:true,expiry:expiresAt.toISOString(),maxDurationSeconds:this.config.maxVideoDurationSeconds}));
    }
    const assetId=object(result)?result[kind==='IMAGE'?'id':'uid']:null;
    if(typeof assetId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(assetId)||!object(result)||typeof result.uploadURL!=='string') throw new CloudflareError(provider,200,'invalid upload grant');
    let url:URL;
    try{url=new URL(result.uploadURL);}catch{throw new CloudflareError(provider,200,'invalid upload URL');}
    const hosts=kind==='IMAGE'?['upload.imagedelivery.net']:['upload.videodelivery.net','upload.cloudflarestream.com'];
    if(kind==='VIDEO'&&/^[a-z0-9]{4,64}$/.test(this.config.streamCode??'')){
      hosts.push('customer-'+this.config.streamCode+'.cloudflarestream.com','customer-'+this.config.streamCode+'.videodelivery.net');
    }
    if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||!hosts.includes(url.hostname)){
      // The authenticated provider has allocated an asset, but no grant has been returned to our caller.
      // Best effort release of the unused allocation; do not expose the URL or provider body.
      try{await this.deleteAsset(kind,assetId);}catch{throw new CloudflareError(provider,200,'unexpected upload host; cleanup failed');}
      throw new CloudflareError(provider,200,'unexpected upload host');
    }
    return {assetId,uploadUrl:result.uploadURL};
  }
  async inspectAsset(kind:'IMAGE'|'VIDEO',id:string):Promise<{state:'PENDING'|'READY'|'FAILED';durationSeconds?:number}&Partial<MediaDimensions>>{
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw Error('Invalid asset ID');
    const provider=kind==='IMAGE'?'images':'stream';
    const result=await this.get(provider,(kind==='IMAGE'?'/images/v1/':'/stream/')+encodeURIComponent(id));
    if(!object(result)||result[kind==='IMAGE'?'id':'uid']!==id)throw new CloudflareError(provider,200,'asset identity mismatch');
    if(result.requireSignedURLs!==true)throw new CloudflareError(provider,200,'asset privacy not confirmed');
    if(kind==='IMAGE'){
      if(result.draft===true)return {state:'PENDING'};
      if(result.draft!==undefined&&result.draft!==false)throw new CloudflareError(provider,200,'invalid draft state');
      if(!Array.isArray(result.variants)||!result.variants.some(v=>typeof v==='string'&&v==='https://imagedelivery.net/'+this.config.imagesHash+'/'+id+'/'+this.config.imagesVariant))throw new CloudflareError(provider,200,'configured delivery variant not confirmed');
      await this.verifyImages();
      return {state:'READY'};
    }
    const status=result.status;
    if(object(status)&&status.state==='error')return {state:'FAILED'};
    if(result.readyToStream!==true||!object(status)||status.state!=='ready')return {state:'PENDING'};
    const duration=result.duration,size=result.size;
    if(typeof duration!=='number'||!Number.isFinite(duration)||duration<=0||typeof size!=='number'||!Number.isFinite(size)||size<=0)throw new CloudflareError(provider,200,'video metadata incomplete');
    if(duration>this.config.maxVideoDurationSeconds||size>this.config.maxVideoBytes)return {state:'FAILED'};
    const dimensions=object(result.input)?validDimensions(result.input.width,result.input.height):null;
    return {state:'READY',durationSeconds:duration,...(dimensions??{})};
  }
  async streamPlaybackToken(id:string,expiresAt:number){
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!Number.isSafeInteger(expiresAt)||expiresAt<=Math.floor(Date.now()/1000))throw Error('Invalid playback request');
    const result=await this.get('stream','/stream/'+encodeURIComponent(id)+'/token','POST',JSON.stringify({exp:expiresAt}));
    if(!object(result)||typeof result.token!=='string'||result.token.length>8192||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(result.token))throw new CloudflareError('stream',200,'invalid playback token');
    return result.token;
  }
  async deleteAsset(kind:'IMAGE'|'VIDEO',id:string){
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw Error('Invalid asset ID');
    const provider=kind==='IMAGE'?'images':'stream';
    try{await this.get(provider,(kind==='IMAGE'?'/images/v1/':'/stream/')+encodeURIComponent(id),'DELETE');}
    catch(e){if(!(e instanceof CloudflareError)||e.status!==404)throw e;}
  }
  async verifyImages(){
    // List first to distinguish an inaccessible Images account from a missing variant.
    const listed=await this.get('images','/images/v1/variants');
    if(!object(listed)||!object(listed.variants)) throw new CloudflareError('images',200,'invalid variants list');
    if(!Object.prototype.hasOwnProperty.call(listed.variants,this.config.imagesVariant))
      throw new CloudflareError('images',404,'configured variant absent; create it in Hosted images > Delivery or correct CLOUDFLARE_IMAGES_VARIANT');
    const result=await this.get('images','/images/v1/variants/'+encodeURIComponent(this.config.imagesVariant));
    if(!object(result)||!object(result.variant)||result.variant.id!==this.config.imagesVariant||result.variant.neverRequireSignedURLs!==false)
      throw new CloudflareError('images',200,'variant missing or public access override not explicitly disabled');
    return {variant:this.config.imagesVariant,privateVariant:true};
  }
  async verifyStream(){
    const result=await this.get('stream','/stream?limit=1');
    if(!Array.isArray(result))throw new CloudflareError('stream',200,'invalid video list');
    return {accessible:true};
  }
}
