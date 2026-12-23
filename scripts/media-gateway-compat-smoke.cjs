// Read-only acceptance for deployed playback routes. No secrets, asset IDs,
// signed URLs, response bodies, or exception messages are printed.
const API='https://stories-api.kilogram.info/api/v1/stories';
const WEB='https://kilogram.info/_kg-stories';
const GATEWAY='stories-media.kilogram.info';
const LEGACY='imagedelivery.net';
const variants={default:'kgstory1920',economy:'kgstory960',premium:'kgstory1280',hd:'kgstory1920'};
const check=condition=>{if(!condition)throw Error('Compatibility check failed');};

function grant(payload,host,tier,storyEnd,now){
 check(payload?.kind==='IMAGE'&&typeof payload.playbackUrl==='string'&&typeof payload.expiresAt==='string');
 const url=payload.playbackUrl;
 const match=host===GATEWAY
  ? /^https:\/\/stories-media\.kilogram\.info\/v1\/image\/[A-Za-z0-9_-]{1,128}\/(kgstory960|kgstory1280|kgstory1920)\?exp=([1-9][0-9]{0,12})&sig=[a-f0-9]{64}$/.exec(url)
  : /^https:\/\/imagedelivery\.net\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]{1,128}\/(kgstory960|kgstory1280|kgstory1920)\?exp=([1-9][0-9]{0,12})&sig=[a-f0-9]{64}$/.exec(url);
 check(match&&match[0]===url&&match[1]===variants[tier]);
 const expiry=Number(match[2])*1000;
 check(expiry===Date.parse(payload.expiresAt)&&expiry>now&&expiry<=now+300000&&expiry<=storyEnd);
 return url;
}

async function run({mode,apiOnly=false,request=fetch,clock=Date.now,report=console.log}){
 check(mode==='--disabled'||mode==='--active');
 const enabled=mode==='--active';
 async function json(url){
  const res=await request(url,{signal:AbortSignal.timeout(15000),redirect:'error',credentials:'omit',cache:'no-store',headers:{Accept:'application/json'}});
  try{
   check(res.status===200&&!res.redirected&&/\bno-store\b/.test(res.headers.get('cache-control')??''));
   check((res.headers.get('content-type')??'').startsWith('application/json'));
   return await res.json();
  }finally{if(res.body&&!res.body.locked)await res.body.cancel().catch(()=>{});}
 }
 const feed=await json(API+'/feed?locale=all');
 check(Array.isArray(feed?.items));
 const story=feed.items.find(item=>typeof item?.id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(item.id)&&item.media?.kind==='IMAGE'&&Date.parse(item.publishAt)<=clock()&&Date.parse(item.expiresAt)>clock()+45000);
 if(!story)throw Error('No eligible active IMAGE story');
 report('active-image PASS');
 const root=API+'/'+story.id+'/playback',web=WEB+'/playback/'+story.id;
 const selected=enabled?GATEWAY:LEGACY;
 let sample;
 async function probe(label,path,host,tier){
  const result=grant(await json(path),host,tier,Date.parse(story.expiresAt),clock());
  report(label+' PASS HTTP 200 '+host+' '+tier);
  return result;
 }
 await probe('api-legacy',root,LEGACY,'default');
 await probe('api-legacy-adaptive',root+'?quality=economy',LEGACY,'economy');
 await probe('api-opt-in-default',root+'?delivery=gateway-v1',selected,'default');
 for(const tier of ['economy','premium','hd']){
  sample=await probe('api-opt-in-'+tier,root+'?delivery=gateway-v1&quality='+tier,selected,tier);
 }
 const malformed=await request(root+'?delivery=gateway-v1&delivery=legacy',{signal:AbortSignal.timeout(15000),redirect:'error',credentials:'omit'});
 try{check(malformed.status===400&&!malformed.redirected);}finally{await malformed.body?.cancel().catch(()=>{});}
 report('duplicate-delivery PASS HTTP 400');
 if(!apiOnly){
  await probe('web-legacy',web,LEGACY,'default');
  await probe('web-legacy-adaptive',web+'/economy',LEGACY,'economy');
  await probe('web-opt-in-default',web+'/gateway-v1',selected,'default');
  sample=await probe('web-opt-in-adaptive',web+'/gateway-v1/economy',selected,'economy');
 }
 if(enabled){
  const r=await request(sample,{signal:AbortSignal.timeout(15000),redirect:'error',credentials:'omit',headers:{Accept:'image/png,image/jpeg;q=0.9'}});
  try{
   check(r.status===200&&!r.redirected&&['image/png','image/jpeg'].includes(r.headers.get('content-type')));
   check(r.headers.get('cache-control')==='private, no-store');
   const cache=r.headers.get('x-stories-media-cache');
   check(cache==='HIT'||cache==='MISS');
   const size=Number(r.headers.get('content-length'));
   check(Number.isSafeInteger(size)&&size>0&&size<=10000000);
   const reader=r.body?.getReader();check(reader);let received=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;received+=value.byteLength;check(received<=size);}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   check(received===size);
   report('gateway-image PASS HTTP 200 '+cache);
  }finally{if(r.body&&!r.body.locked)await r.body.cancel().catch(()=>{});}
 }
}
module.exports={run,grant};
if(require.main===module){
 const [mode,...args]=process.argv.slice(2);
 (async()=>{
  check(args.length<=1&&args.every(a=>a==='--api-only'));
  await run({mode,apiOnly:args.includes('--api-only')});
  console.log('Gateway compatibility PASS');
 })().catch(error=>{
  // Only surface this exact harmless diagnostic; all others may embed URLs.
  if(error?.message==='No eligible active IMAGE story')console.error('Publish one active IMAGE story with at least 45 seconds remaining and rerun.');
  console.error('Gateway compatibility FAILED (see last completed case; no grant details logged)');
  process.exitCode=1;
 });
}
