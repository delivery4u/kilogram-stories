import type { MediaConfig } from './config';

type Provider='images'|'stream';
type JsonObject=Record<string,unknown>;
function object(v:unknown):v is JsonObject {return !!v && typeof v==='object' && !Array.isArray(v);}
export class CloudflareError extends Error {
  constructor(public readonly provider:Provider,public readonly status:number,public readonly reason:string){
    super('Cloudflare '+provider+' '+reason+' (HTTP '+status+')');
  }
}
export class CloudflareMediaClient {
  constructor(private readonly config:MediaConfig,private readonly request:typeof fetch=fetch){}
  private async get(provider:Provider,path:string):Promise<unknown>{
    const token=provider==='images'?this.config.imagesToken:this.config.streamToken;
    let response:Response;
    try {
      response=await this.request('https://api.cloudflare.com/client/v4/accounts/'+this.config.accountId+path,{
        method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(10000)
      });
    } catch {throw new CloudflareError(provider,0,'transport failure');}
    if(!response.ok){await response.body?.cancel().catch(()=>{});throw new CloudflareError(provider,response.status,'request rejected');}
    let data:unknown;
    try{
      const reader=response.body?.getReader();
      if(!reader)throw Error();
      const parts:Uint8Array[]=[];let total=0;
      try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>1048576){await reader.cancel();throw Error();}parts.push(value);}}
      finally{reader.releaseLock();}
      data=JSON.parse(Buffer.concat(parts).toString('utf8'));
    }catch{throw new CloudflareError(provider,response.status,'invalid response');}
    if(!object(data)||data.success!==true||!('result' in data)) throw new CloudflareError(provider,response.status,'API failure');
    return data.result;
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
