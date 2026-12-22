const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createHmac}=require('node:crypto');
const ts=require('typescript');
// Actual policy, playback service and controller; only Nest decorators, Prisma
// transport and the existing Stream provider are stubbed (no network/DB writes).
class BadRequestException extends Error{};class NotFoundException extends Error{};class ConflictException extends Error{};class BadGatewayException extends Error{};class HttpException extends Error{};
const decorator=()=>()=>{};
const nest={Res:decorator,Injectable:decorator,Controller:decorator,Get:decorator,Query:decorator,Header:decorator,Headers:decorator,Param:decorator,Post:decorator,Body:decorator,UseGuards:decorator,BadRequestException,NotFoundException,ConflictException,BadGatewayException,HttpException};
const config={accountId:'a'.repeat(32),imagesToken:'secret-token',imagesHash:'abcdefgh',imagesSigningKey:'test-signing-key-only',imagesVariant:'original',streamCode:'abcd'};
let streamCalls=0, providerCalls=0;
class CloudflareMediaClient{async streamPlaybackToken(){streamCalls++;return 'a.b.c';}}
const cache=new Map();
function load(relative){
 const file=path.resolve(__dirname,'..',relative);
 if(cache.has(file))return cache.get(file).exports;
 const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true},reportDiagnostics:true});
 assert.equal(compiled.diagnostics.length,0,file);
 const module={exports:{}};cache.set(file,module);
 new Function('module','exports','require',compiled.outputText)(module,module.exports,name=>{
  if(name==='@nestjs/common')return nest;
  if(name==='@prisma/client'||name==='../database'||name==='../stories/admin-auth'||name==='../stories/admin.controller')return {};
  if(name==='./config')return {readMediaConfig:()=>config};
  if(name==='./cloudflare')return {CloudflareMediaClient};
  if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name+'.ts'));
  return require(name);
 });return module.exports;
}
const {imageProfiles,isImageQuality,verifyAdaptiveVariant,createAdaptiveImagePolicy}=load('src/media/adaptive-images.ts');
const {MediaPlaybackService,signedImageUrl,publicImageExpiry}=load('src/media/playback.ts');
const {PublicPlaybackController}=load('src/media/playback.controller.ts');
function answer(p,overrides={}){return {success:true,result:{variant:{id:p.variant,neverRequireSignedURLs:false,options:{width:p.edge,height:p.edge,metadata:'none',fit:'scale-down'},...overrides}}};}
const response=(data,status=200)=>new Response(JSON.stringify(data),{status});
const enabled={STORIES_ADAPTIVE_IMAGES_ENABLED:'true'};
test('closed tier vocabulary, disabled policy fails closed and default shares HD',async()=>{
 let calls=0;const policy=createAdaptiveImagePolicy(async()=>{calls++;return true;});
 for(const q of ['default','economy','premium','hd'])assert.equal(isImageQuality(q),true);
 for(const q of [null,[],['hd'],'HD','kgstory960','../hd','public','',{},undefined])assert.equal(isImageQuality(q),false);
 await assert.rejects(policy(config,'hd',{}),BadGatewayException);await assert.rejects(policy(config,'public',enabled),BadGatewayException);assert.equal(calls,0);assert.equal((await policy(config,'default',enabled)).imagesVariant,'kgstory1920');assert.equal((await policy(config,'hd',enabled)).imagesVariant,'kgstory1920');assert.equal(calls,1);
});
test('provider must confirm exact private named scale-down variant with no metadata',async()=>{
 const p=imageProfiles.premium;
 const ok=await verifyAdaptiveVariant(config,p,async(url,init)=>{
  assert.equal(url,`https://api.cloudflare.com/client/v4/accounts/${config.accountId}/images/v1/variants/kgstory1280`);
  assert.equal(init.redirect,'error');assert.equal(init.headers.Authorization,'Bearer '+config.imagesToken);assert.ok(init.signal);return response(answer(p));
 });assert.equal(ok,true);
 for(const v of [{neverRequireSignedURLs:true},{neverRequireSignedURLs:undefined},{id:'other'},{options:{fit:'crop',metadata:'none',width:p.edge,height:p.edge}},{options:{fit:'scale-down',metadata:'keep',width:p.edge,height:p.edge}},{options:{fit:'scale-down',metadata:'none',width:1,height:p.edge}}]) assert.equal(await verifyAdaptiveVariant(config,p,async()=>response(answer(p,v))),false);
 for(const fn of [async()=>response({},403),async()=>new Response('x'.repeat(70000)),async()=>{throw Error('secret');}])assert.equal(await verifyAdaptiveVariant(config,p,fn),false);
});
test('coalesces requests, positive and negative cache TTL, failure denies delivery',async()=>{
 let now=0,calls=0,allow=true;const policy=createAdaptiveImagePolicy(async()=>{calls++;return allow;},()=>now);
 const results=await Promise.all(Array.from({length:8},()=>policy(config,'economy',enabled)));
 assert.ok(results.every(x=>x.imagesVariant==='kgstory960'));assert.equal(calls,1);assert.equal(config.imagesVariant,'original');
 now=299999;assert.equal((await policy(config,'economy',enabled)).imagesVariant,'kgstory960');assert.equal(calls,1);
 now=300000;allow=false;await assert.rejects(policy(config,'economy',enabled),BadGatewayException);assert.equal(calls,2);
 now=329999;await assert.rejects(policy(config,'economy',enabled),BadGatewayException);assert.equal(calls,2);
 now=330000;allow=true;assert.equal((await policy(config,'economy',enabled)).imagesVariant,'kgstory960');assert.equal(calls,3);
});
test('signature binds selected variant path and unchanged expiry',()=>{
 const exp=Math.floor(Date.now()/1000)+100;
 for(const p of Object.values(imageProfiles)){
  const u=new URL(signedImageUrl({...config,imagesVariant:p.variant},'image-id',exp));
  assert.equal(u.pathname,`/${config.imagesHash}/image-id/${p.variant}`);assert.equal(u.searchParams.get('exp'),String(exp));
  assert.equal(u.searchParams.get('sig'),createHmac('sha256',config.imagesSigningKey).update(u.pathname+'?exp='+exp).digest('hex'));
 }
 assert.notEqual(new URL(signedImageUrl(config,'image-id',exp)).searchParams.get('sig'),new URL(signedImageUrl({...config,imagesVariant:'kgstory960'},'image-id',exp)).searchParams.get('sig'));
});
async function withEnv(fn){
 const settings={STORIES_ADAPTIVE_IMAGES_ENABLED:'true',STORIES_PUBLIC_FEED_ENABLED:'true',STORIES_MEDIA_GATEWAY_SIGNING_ENABLED:'false',STORIES_MEDIA_GATEWAY_ADMIN_PREVIEW_ENABLED:'false',STORIES_MEDIA_GATEWAY_HOSTNAME:'stories-media.kilogram.info',STORIES_MEDIA_GATEWAY_SIGNING_KEY:'ab'.repeat(32)};
 const old=Object.keys(settings).map(k=>[k,process.env[k]]);
 Object.assign(process.env,settings);
 try{return await fn();}finally{for(const [k,v] of old)v===undefined?delete process.env[k]:process.env[k]=v;}
}
function dbFixture(kind='IMAGE',missingRecheck=false){const queries=[];const expiresAt=new Date(Date.now()+120000);const row={id:'story',revision:4,expiresAt,media:{id:'media',kind,provider:kind==='IMAGE'?'CLOUDFLARE_IMAGES':'CLOUDFLARE_STREAM',providerAssetId:'asset'}};return {queries,row,db:{story:{findFirst:async q=>{queries.push(q);return queries.length===1?row:missingRecheck?null:{id:'story'};}}}};}
test('public playback uses verified profile, retains visibility fence, and omits extra fields',()=>withEnv(async()=>{
 const original=global.fetch;global.fetch=async()=>{providerCalls++;return response(answer(imageProfiles.premium));};try{
  const f=dbFixture();const service=new MediaPlaybackService(f.db);const result=await service.publicPlayback('story','premium');assert.equal(new URL(result.playbackUrl).pathname,'/abcdefgh/asset/kgstory1280');assert.equal(result.kind,'IMAGE');assert.ok(+result.expiresAt<=+f.row.expiresAt);assert.equal(f.queries.length,2);assert.equal(f.queries[0].where.status,'PUBLISHED');assert.equal(f.queries[1].where.revision,4);assert.deepEqual(Object.keys(result).sort(),['expiresAt','kind','playbackUrl']);
  const rejected=dbFixture('IMAGE',true);await assert.rejects(new MediaPlaybackService(rejected.db).publicPlayback('story','premium'),NotFoundException);
 }finally{global.fetch=original;}
}));
test('default image uses verified HD and video bypasses adaptive provider',()=>withEnv(async()=>{
 const original=global.fetch;let calls=0;global.fetch=async()=>{calls++;return response(answer(imageProfiles.hd));};try{const f=dbFixture();const image=await new MediaPlaybackService(f.db).publicPlayback('story');assert.equal(new URL(image.playbackUrl).pathname,'/abcdefgh/asset/kgstory1920');const v=dbFixture('VIDEO');const video=await new MediaPlaybackService(v.db).publicPlayback('story','premium');assert.equal(video.playbackUrl,'https://customer-abcd.cloudflarestream.com/a.b.c/manifest/video.m3u8');assert.equal(calls,1);assert.equal(streamCalls,1);}finally{global.fetch=original;}
}));
test('controller defaults legacy callers and rejects arbitrary, repeated or malformed quality',()=>withEnv(async()=>{
 const calls=[];const controller=new PublicPlaybackController({publicPlayback:async(...a)=>{calls.push(a);return {};}});
 await controller.playback('story');await controller.playback('story','economy');await controller.playback('story','premium',undefined,'gateway-v1');await controller.playback('story','hd',undefined,'legacy');assert.deepEqual(calls,[['story','default','legacy'],['story','economy','legacy'],['story','premium','gateway-v1'],['story','hd','legacy']]);
 for(const quality of ['kgstory960','../hd',['hd','premium'],null,''])assert.throws(()=>controller.playback('story',quality),BadRequestException);
 for(const d of ['','GATEWAY-V1','gateway-v2','https://evil.example',null,[],['gateway-v1'],['legacy','gateway-v1'],{},true])assert.throws(()=>controller.playback('story','hd',undefined,d),BadRequestException);
 assert.equal(calls.length,4);
 process.env.STORIES_PUBLIC_FEED_ENABLED='false';assert.throws(()=>controller.playback('story','hd'),NotFoundException);
}));

test('warmup verifies three profiles and refreshes before hard expiry',async()=>{
 let now=0,calls=0;
 const policy=createAdaptiveImagePolicy(async()=>{calls++;return true;},()=>now);
 await policy.warm(config,{});assert.equal(calls,0);
 await policy.warm(config,enabled);assert.equal(calls,3);
 now=230000;await policy.warm(config,enabled);assert.equal(calls,3);
 now=240000;await policy.warm(config,enabled);assert.equal(calls,6);
 now=300000;assert.equal((await policy(config,'hd',enabled)).imagesVariant,'kgstory1920');assert.equal(calls,6);
});
test('failed warm refresh immediately denies delivery',async()=>{
 let now=0,allow=true;
 const policy=createAdaptiveImagePolicy(async()=>allow,()=>now);
 await policy.warm(config,enabled);
 now=240000;allow=false;await policy.warm(config,enabled);
 await assert.rejects(policy(config,'premium',enabled),BadGatewayException);
 now=270000;allow=true;await policy.warm(config,enabled);
 assert.equal((await policy(config,'premium',enabled)).imagesVariant,'kgstory1280');
});

test('stable image grants share expiry within a minute without extending lifetime',()=>{
 const now=1800000001000, end=new Date(now+900000);
 const a=publicImageExpiry(end,now,true);
 assert.equal(a,publicImageExpiry(end,now+58000,true));
 assert.equal(publicImageExpiry(end,now+59000,true),a+60);
 assert.ok(a<=Math.floor(now/1000)+300);
 assert.ok(a>=Math.floor(now/1000)+241);
 assert.equal(publicImageExpiry(end,now,false),Math.floor(now/1000)+300);
});
test('stable expiry respects exact story expiry and rejects expired stories',()=>{
 const now=1800000001000,end=new Date(now+12000);
 assert.equal(publicImageExpiry(end,now,true),Math.floor(+end/1000));
 assert.throws(()=>publicImageExpiry(new Date(now),now,true),NotFoundException);
});
test('stable expiry produces identical signed URL for same asset and variant',()=>{
 const now=Date.now(),end=new Date(now+900000);
 const start=Math.floor(now/60000)*60000;
 const a=publicImageExpiry(end,start,true),b=publicImageExpiry(end,start+59000,true);
 assert.equal(signedImageUrl(config,'asset',a),signedImageUrl(config,'asset',b));
 assert.notEqual(signedImageUrl(config,'asset',a),signedImageUrl({...config,imagesVariant:'kgstory960'},'asset',b));
});

test('playback timing header preserves response contract',()=>withEnv(async()=>{
 const headers={};const payload={kind:'IMAGE'};
 const controller=new PublicPlaybackController({publicPlayback:async()=>payload});
 assert.equal(await controller.playback('story','default',{setHeader:(k,v)=>headers[k]=v}),payload);
 assert.match(headers['Server-Timing'],/^playback;dur=\d+\.\d$/);
}));

test('all public image tiers fail closed on provider failure',()=>withEnv(async()=>{
 const original=global.fetch;global.fetch=async()=>response({},503);try{
 for(const q of ['default','economy','premium','hd']){const f=dbFixture();await assert.rejects(new MediaPlaybackService(f.db).publicPlayback('story',q),BadGatewayException);assert.equal(f.queries.length,1);}
 }finally{global.fetch=original;}
}));

function previewFixture(kind='IMAGE',invalidRecheck=false){
 const queries=[];
 const row={id:'story',status:'DRAFT',revision:4,channel:{enabled:true},media:{id:'media',status:'PENDING',verifiedAt:new Date(),kind,provider:kind==='IMAGE'?'CLOUDFLARE_IMAGES':'CLOUDFLARE_STREAM',providerAssetId:'asset'}};
 return {queries,row,db:{story:{findUnique:async q=>{queries.push(q);return queries.length===2&&invalidRecheck?{...row,revision:5}:row;}}}};
}
const gatewayHost='stories-media.kilogram.info',legacyHost='imagedelivery.net';
async function usingProvider(fn){
 const original=global.fetch;
 global.fetch=async url=>{
  const variant=Object.values(imageProfiles).find(p=>String(url).endsWith('/'+p.variant));
  assert.ok(variant);
  return response(answer(variant));
 };
 try{return await fn();}finally{global.fetch=original;}
}
test('compatibility rollout: master off, legacy clients unaffected even when master on, all opt-in tiers sign exactly',()=>withEnv(()=>usingProvider(async()=>{
 for(const flag of [undefined,'false','true']){
  if(flag===undefined)delete process.env.STORIES_MEDIA_GATEWAY_SIGNING_ENABLED;else process.env.STORIES_MEDIA_GATEWAY_SIGNING_ENABLED=flag;
  for(const tier of ['default','economy','premium','hd']){
   const variant=imageProfiles[tier==='default'?'hd':tier].variant;
   for(const capability of [undefined,'legacy','gateway-v1']){
    const f=dbFixture();
    const result=await new MediaPlaybackService(f.db).publicPlayback('story',tier,capability);
    const url=new URL(result.playbackUrl);
    const gateway=flag==='true'&&capability==='gateway-v1';
    assert.equal(url.hostname,gateway?gatewayHost:legacyHost);
    assert.equal(url.pathname,gateway?'/v1/image/asset/'+variant:'/abcdefgh/asset/'+variant);
    const exp=+url.searchParams.get('exp');
    assert.equal(+result.expiresAt,exp*1000);
    assert.ok(+result.expiresAt<=+f.row.expiresAt);
    assert.ok(exp<=Math.floor(Date.now()/1000)+300);
    assert.equal(f.queries.length,2);
    if(gateway){
     const mac=createHmac('sha256',Buffer.from(process.env.STORIES_MEDIA_GATEWAY_SIGNING_KEY,'hex')).update(['kg-stories-media','v1','image-playback','GET',gatewayHost,url.pathname,String(exp)].join('\n')).digest('hex');
     assert.equal(url.searchParams.get('sig'),mac);
    }
   }
  }
 }
})));
test('opt-in with invalid enabled signing config fails closed; explicit legacy remains compatible',()=>withEnv(()=>usingProvider(async()=>{
 process.env.STORIES_MEDIA_GATEWAY_SIGNING_ENABLED='true';
 for(const [key,bad] of [['STORIES_MEDIA_GATEWAY_SIGNING_KEY',''],['STORIES_MEDIA_GATEWAY_HOSTNAME','evil.example'],['STORIES_MEDIA_GATEWAY_SIGNING_ENABLED','invalid']]){
  const old=process.env[key];process.env[key]=bad;
  try{
   await assert.rejects(new MediaPlaybackService(dbFixture().db).publicPlayback('story','hd','gateway-v1'),BadGatewayException);
   assert.equal(new URL((await new MediaPlaybackService(dbFixture().db).publicPlayback('story','hd')).playbackUrl).hostname,legacyHost);
  }finally{process.env[key]=old;}
 }
})));
test('opt-in never bypasses active/revision fence or provider verification',()=>withEnv(()=>usingProvider(async()=>{
 process.env.STORIES_MEDIA_GATEWAY_SIGNING_ENABLED='true';
 await assert.rejects(new MediaPlaybackService(dbFixture('IMAGE',true).db).publicPlayback('story','hd','gateway-v1'),NotFoundException);
 const original=global.fetch;global.fetch=async()=>response({},503);
 try{await assert.rejects(new MediaPlaybackService(dbFixture().db).publicPlayback('story','hd','gateway-v1'),BadGatewayException);}finally{global.fetch=original;}
})));
test('ADMIN preview has independent default-off switch and preserves draft/revision checks',()=>withEnv(()=>usingProvider(async()=>{
 for(const master of ['false','true']){
  process.env.STORIES_MEDIA_GATEWAY_SIGNING_ENABLED=master;
  for(const admin of [undefined,'false','true']){
   if(admin===undefined)delete process.env.STORIES_MEDIA_GATEWAY_ADMIN_PREVIEW_ENABLED;else process.env.STORIES_MEDIA_GATEWAY_ADMIN_PREVIEW_ENABLED=admin;
   const f=previewFixture();
   const result=await new MediaPlaybackService(f.db).preview('story');
   assert.equal(new URL(result.playbackUrl).hostname,master==='true'&&admin==='true'?gatewayHost:legacyHost);
   assert.equal(f.queries.length,2);
  }
 }
 await assert.rejects(new MediaPlaybackService(previewFixture('IMAGE',true).db).preview('story'),NotFoundException);
 const invalid=previewFixture();invalid.row.channel.enabled=false;
 await assert.rejects(new MediaPlaybackService(invalid.db).preview('story'),NotFoundException);
 process.env.STORIES_MEDIA_GATEWAY_SIGNING_KEY='';
 await assert.rejects(new MediaPlaybackService(previewFixture().db).preview('story'),BadGatewayException);
 process.env.STORIES_MEDIA_GATEWAY_ADMIN_PREVIEW_ENABLED='invalid';
 await assert.rejects(new MediaPlaybackService(previewFixture().db).preview('story'),BadGatewayException);
})));
test('Stream playback and preview are independent of gateway switches and variant verification',()=>withEnv(async()=>{
 process.env.STORIES_MEDIA_GATEWAY_SIGNING_ENABLED='true';
 process.env.STORIES_MEDIA_GATEWAY_ADMIN_PREVIEW_ENABLED='true';
 process.env.STORIES_MEDIA_GATEWAY_SIGNING_KEY='';
 const original=global.fetch;global.fetch=async()=>assert.fail('Video must not verify Images');
 try{
  for(const capability of ['legacy','gateway-v1']){
   const result=await new MediaPlaybackService(dbFixture('VIDEO').db).publicPlayback('story','premium',capability);
   assert.equal(result.playbackUrl,'https://customer-abcd.cloudflarestream.com/a.b.c/manifest/video.m3u8');
  }
  assert.equal((await new MediaPlaybackService(previewFixture('VIDEO').db).preview('story')).playbackUrl,'https://customer-abcd.cloudflarestream.com/a.b.c/manifest/video.m3u8');
 }finally{global.fetch=original;}
}));
