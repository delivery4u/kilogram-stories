import { BadGatewayException } from '@nestjs/common';
import type { MediaConfig } from './config';

// A client selects only a quality tier, never a provider variant or URL.
export const imageProfiles = {
 economy: {variant:'kgstory960',edge:960},
 premium: {variant:'kgstory1280',edge:1280},
 hd: {variant:'kgstory1920',edge:1920},
} as const;
export type ImageQuality = 'default' | keyof typeof imageProfiles;
export function isImageQuality(value:unknown):value is ImageQuality {
 return value==='default'||value==='economy'||value==='premium'||value==='hd';
}

// Only a bounded, authenticated provider read is needed to verify a new profile.
// This also rejects a crop, upscaling configuration or EXIF retention.
export async function verifyAdaptiveVariant(config:MediaConfig,profile:typeof imageProfiles[keyof typeof imageProfiles],request:typeof fetch=fetch):Promise<boolean>{
 try{
  const response=await request('https://api.cloudflare.com/client/v4/accounts/'+config.accountId+'/images/v1/variants/'+profile.variant,{
   headers:{Authorization:'Bearer '+config.imagesToken,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(1200),
  });
  const reader=response.body?.getReader();
  if(!reader)return false;
  try{
   if(!response.ok)return false;
   const chunks:Uint8Array[]=[];let total=0;
   while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>65536)return false;chunks.push(value);}
   const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
   const v=data?.result?.variant,o=v?.options;
   return data?.success===true&&v?.id===profile.variant&&v.neverRequireSignedURLs===false&&o?.fit==='scale-down'&&o.metadata==='none'&&o.width===profile.edge&&o.height===profile.edge;
  }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
 }catch{return false;}
}

// At most three entries per service instance; coalesce simultaneous requests.
// Default shares HD verification. Never fall back to the legacy signed variant.
export function createAdaptiveImagePolicy(verify=verifyAdaptiveVariant,clock=Date.now){
 const cache=new Map<keyof typeof imageProfiles,{account:string;until:number;pending:Promise<boolean>}>();
 const policy=async (config:MediaConfig,quality:ImageQuality,env:NodeJS.ProcessEnv=process.env):Promise<MediaConfig>=>{
  if(env.STORIES_ADAPTIVE_IMAGES_ENABLED!=='true'||!isImageQuality(quality))throw new BadGatewayException('Media playback unavailable');
  const tier=quality==='default'?'hd':quality;
  const profile=imageProfiles[tier];
  const account=config.accountId+':'+config.imagesHash;
  let entry=cache.get(tier);
  if(!entry||entry.account!==account||entry.until<=clock()){
   const fresh={account,until:Infinity,pending:Promise.resolve(false)};
   fresh.pending=Promise.resolve().then(()=>verify(config,profile)).catch(()=>false).then(ok=>{fresh.until=clock()+(ok?300000:30000);return ok;});
   entry=fresh;cache.set(tier,fresh);
  }
  if(!await entry.pending)throw new BadGatewayException('Media playback unavailable');
  return {...config,imagesVariant:profile.variant};
 };
 // Refresh before the hard TTL, without extending trust in an expired verification.
 const warm=async (config:MediaConfig,env:NodeJS.ProcessEnv=process.env)=>{
  if(env.STORIES_ADAPTIVE_IMAGES_ENABLED!=='true')return;
  const account=config.accountId+':'+config.imagesHash;
  await Promise.all((Object.keys(imageProfiles) as (keyof typeof imageProfiles)[]).map(async quality=>{
   const entry=cache.get(quality);
   if(entry?.account===account&&entry.until!==Infinity&&entry.until>clock()&&entry.until-clock()<=60000){
    // Keep the existing verification until its original deadline. A separate
    // refresh is coalesced by the warmup caller, and replaces it on completion.
    const ok=await verify(config,imageProfiles[quality]).catch(()=>false);
    if(cache.get(quality)===entry)cache.set(quality,{account,until:clock()+(ok?300000:30000),pending:Promise.resolve(ok)});
   }else await policy(config,quality,env).catch(()=>undefined);
  }));
 };
 return Object.assign(policy,{warm});
}
