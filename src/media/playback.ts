import { createHmac } from 'node:crypto';
import { gatewayImageUrl } from './gateway-signing';
import { BadGatewayException, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { StoriesDatabase } from '../database';
import { MediaConfig, readMediaConfig } from './config';
import { CloudflareMediaClient } from './cloudflare';
import { activeStoryWhere } from '../stories/listing-target';
import { readDeliveredImageDimensions, validDimensions } from './dimensions';
import { createAdaptiveImagePolicy, type ImageQuality } from './adaptive-images';

// Compatibility negotiation only; it is not an authorization mechanism.
// Missing capability keeps older deployed clients on direct signed delivery.
export type PlaybackDelivery = 'legacy' | 'gateway-v1';
export function isPlaybackDelivery(value:unknown):value is PlaybackDelivery {
 return value==='legacy'||value==='gateway-v1';
}
function adminGatewayRequested(env=process.env){
 const flag=env.STORIES_MEDIA_GATEWAY_ADMIN_PREVIEW_ENABLED;
 if(flag===undefined||flag==='false')return false;
 if(flag==='true')return true;
 throw new BadGatewayException('Media playback unavailable');
}

export function signedImageUrl(config:MediaConfig,id:string,exp:number){
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!Number.isSafeInteger(exp)||exp<=Math.floor(Date.now()/1000))throw Error('Invalid image playback request');
 const url=new URL('https://imagedelivery.net/'+config.imagesHash+'/'+id+'/'+config.imagesVariant);
 url.searchParams.set('exp',String(exp));
 // Cloudflare Images signs the pathname and query (including exp, excluding sig).
 const sig=createHmac('sha256',config.imagesSigningKey).update(url.pathname+'?'+url.searchParams.toString()).digest('hex');
 url.searchParams.set('sig',sig);
 return url.toString();
}
export function publicPlaybackExpiry(expiresAt:Date,now=Date.now()){
 const exp=Math.min(Math.floor(expiresAt.getTime()/1000),Math.floor(now/1000)+300);
 if(exp<=Math.floor(now/1000))throw new NotFoundException();
 return exp;
}
// Round down only: grants remain bounded by the original five-minute cap.
export function publicImageExpiry(expiresAt:Date,now=Date.now(),enabled=process.env.STORIES_STABLE_IMAGE_GRANTS_ENABLED==='true'){
 const exp=publicPlaybackExpiry(expiresAt,now);
 return enabled?Math.min(exp,Math.floor((Math.floor(now/1000)+300)/60)*60):exp;
}
export function adminPreviewAllowed(row:{status:string;publishAt:Date|null;expiresAt:Date|null;channel:{enabled:boolean};media:{status:string;verifiedAt:Date|null;providerAssetId:string|null}|null},now:Date){
 const m=row.media;
 if(!row.channel.enabled||!m?.verifiedAt||!m.providerAssetId||m.status==='FAILED')return false;
 if(row.status==='DRAFT')return m.status==='PENDING'||m.status==='READY';
 return row.status==='PUBLISHED'&&m.status==='READY'&&!!row.publishAt&&!!row.expiresAt&&row.expiresAt>now;
}

@Injectable()
export class MediaPlaybackService{
 private readonly adaptiveImage=createAdaptiveImagePolicy();
 constructor(private readonly db:StoriesDatabase){}
 private warmTimer?:ReturnType<typeof setInterval>;
 private warming=false;
 onModuleInit(){
  if(process.env.STORIES_ADAPTIVE_WARMUP_ENABLED!=='true')return;
  const warm=async()=>{
   if(this.warming||process.env.STORIES_PUBLIC_FEED_ENABLED!=='true'||process.env.STORIES_ADAPTIVE_IMAGES_ENABLED!=='true')return;
   this.warming=true;
   try{const config=readMediaConfig(process.env);if(config)await this.adaptiveImage.warm(config);}catch{/* public image delivery remains fail closed */}finally{this.warming=false;}
  };
  void warm();
  this.warmTimer=setInterval(()=>void warm(),30000);
  this.warmTimer.unref();
 }
 onModuleDestroy(){if(this.warmTimer)clearInterval(this.warmTimer);}

 private async sign(config:MediaConfig,kind:'IMAGE'|'VIDEO',id:string,exp:number,requestGateway:boolean){
  try{
   if(kind==='IMAGE'){
    const gateway=requestGateway?gatewayImageUrl(id,config.imagesVariant,exp):null;
    return gateway??signedImageUrl(config,id,exp);
   }
   const token=await new CloudflareMediaClient(config).streamPlaybackToken(id,exp);
   return 'https://customer-'+config.streamCode+'.cloudflarestream.com/'+token+'/manifest/video.m3u8';
  }catch{throw new BadGatewayException('Media playback unavailable');}
 }
 async preview(storyId:string){
  const config=readMediaConfig(process.env);
  if(!config)throw new NotFoundException();
  const row=await this.db.story.findUnique({where:{id:storyId},include:{media:true,channel:true}});
  const now=new Date();
  if(!row||!adminPreviewAllowed(row,now)||!row.media?.providerAssetId)throw new NotFoundException();
  const m=row.media;
  if(m.provider!==(m.kind==='IMAGE'?'CLOUDFLARE_IMAGES':'CLOUDFLARE_STREAM'))throw new NotFoundException();
  const exp=row.status==='PUBLISHED'?publicPlaybackExpiry(row.expiresAt!,now.getTime()):Math.floor(now.getTime()/1000)+300;
  const delivery=m.kind==='IMAGE'?await this.adaptiveImage(config,'default'):config;
  const playbackUrl=await this.sign(delivery,m.kind,m.providerAssetId!,exp,m.kind==='IMAGE'&&adminGatewayRequested());
  const current=await this.db.story.findUnique({where:{id:storyId},include:{media:true,channel:true}});
  if(!current||exp<=Math.floor(Date.now()/1000)||current.revision!==row.revision||current.media?.providerAssetId!==m.providerAssetId||!adminPreviewAllowed(current,new Date()))throw new NotFoundException();
  return {kind:m.kind,playbackUrl,expiresAt:new Date(exp*1000)};
 }
 async publicPlayback(storyId:string,quality:ImageQuality='default',requestedDelivery:PlaybackDelivery='legacy'){
  const config=readMediaConfig(process.env);
  if(!config||process.env.STORIES_PUBLIC_FEED_ENABLED!=='true')throw new NotFoundException();
  const now=new Date();
  const row=await this.db.story.findFirst({where:{id:storyId,...activeStoryWhere(now)},select:{revision:true,expiresAt:true,media:{select:{id:true,kind:true,provider:true,providerAssetId:true}}}});
  if(!row?.expiresAt||!row.media?.providerAssetId)throw new NotFoundException();
  const m=row.media;
  if(m.provider!==(m.kind==='IMAGE'?'CLOUDFLARE_IMAGES':'CLOUDFLARE_STREAM'))throw new NotFoundException();
  const delivery=m.kind==='IMAGE'?await this.adaptiveImage(config,quality):config;
  const exp=m.kind==='IMAGE'?publicImageExpiry(row.expiresAt):publicPlaybackExpiry(row.expiresAt);
  const playbackUrl=await this.sign(delivery,m.kind,m.providerAssetId!,exp,requestedDelivery==='gateway-v1');
  // Recheck after upstream signing, especially for withdrawal or expiry during a Stream request.
  const current=await this.db.story.findFirst({where:{id:storyId,revision:row.revision,...activeStoryWhere(new Date()),media:{is:{id:m.id,status:'READY',verifiedAt:{not:null},providerAssetId:m.providerAssetId,provider:m.provider,playbackUrl:{not:null}}}},select:{id:true}});
  if(!current||exp<=Math.floor(Date.now()/1000))throw new NotFoundException();
  return {kind:m.kind,playbackUrl,expiresAt:new Date(exp*1000)};
 }
 async confirmReady(actorId:string,storyId:string,revision:number){
  const config=readMediaConfig(process.env);
  if(!config)throw new NotFoundException();
  const row=await this.db.story.findUnique({where:{id:storyId},include:{media:true}});
  if(!row||row.status!=='DRAFT'||row.revision!==revision||!row.media?.verifiedAt||!row.media.providerAssetId||row.media.status!=='PENDING')throw new ConflictException('Verified draft required');
  const m=row.media;
  if(m.provider!==(m.kind==='IMAGE'?'CLOUDFLARE_IMAGES':'CLOUDFLARE_STREAM'))throw new ConflictException('Invalid provider');
  let inspected;
  try{inspected=await new CloudflareMediaClient(config).inspectAsset(m.kind,m.providerAssetId!);}catch{throw new BadGatewayException('Media verification unavailable');}
  if(inspected.state!=='READY')throw new ConflictException('Provider not ready');
  // Optional dimensions are obtained from trusted provider data, never from client declarations.
  const dimensions=m.kind==='IMAGE'
   ?await readDeliveredImageDimensions(signedImageUrl(await this.adaptiveImage(config,'default'),m.providerAssetId!,Math.floor(Date.now()/1000)+60))
   :validDimensions(inspected.width,inspected.height);
  // No signed URL persisted. The existing playbackUrl column holds only our relative resolver path.
  const playbackUrl='/api/v1/stories/'+storyId+'/playback';
  return this.db.$transaction(async tx=>{
   const changed=await tx.story.updateMany({where:{id:storyId,status:'DRAFT',revision},data:{revision:{increment:1}}});
   if(changed.count!==1)throw new ConflictException('Draft changed');
   const updated=await tx.storyMedia.updateMany({where:{id:m.id,status:'PENDING',providerAssetId:m.providerAssetId},data:{status:'READY',verifiedAt:new Date(),playbackUrl,width:dimensions?.width??null,height:dimensions?.height??null,durationSeconds:inspected.durationSeconds??null}});
   if(updated.count!==1)throw new ConflictException('Media changed');
   await tx.storyAuditLog.create({data:{storyId,actorId,action:'MEDIA_READY'}});
   return {state:'READY',revision:revision+1};
  });
 }
}
