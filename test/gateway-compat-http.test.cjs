const {test}=require('node:test');
const assert=require('node:assert/strict');
require('reflect-metadata');
const {Module}=require('@nestjs/common');
const {NestFactory}=require('@nestjs/core');
const {PublicPlaybackController,MediaPreviewController}=require('../dist/media/playback.controller');
const {MediaPlaybackService}=require('../dist/media/playback');
const {GatewayGuard}=require('../dist/stories/admin-auth');

test('actual Nest HTTP routes negotiate only exact capability and preserve preview guard',async()=>{
 const saved={};for(const [k,v] of Object.entries({STORIES_PUBLIC_FEED_ENABLED:'true',STORIES_ADMIN_GATEWAY_ENABLED:'true',STORIES_GATEWAY_TOKEN:'ab'.repeat(32)})){saved[k]=process.env[k];process.env[k]=v;}
 const calls=[];
 class TestModule{}
 Module({controllers:[PublicPlaybackController,MediaPreviewController],providers:[GatewayGuard,{provide:MediaPlaybackService,useValue:{
  publicPlayback:async(...a)=>{calls.push(a);return {kind:'IMAGE'};},
  preview:async(...a)=>{calls.push(a);return {kind:'IMAGE'};}
 }}]})(TestModule);
 let app;
 try{
  app=await NestFactory.create(TestModule,{logger:false,abortOnError:false});
  app.set('query parser','simple');
  await app.listen(0,'127.0.0.1');
  const base=await app.getUrl();
  for(const [query,args] of [['',['story','default','legacy']],['?quality=economy',['story','economy','legacy']],['?delivery=gateway-v1&quality=premium',['story','premium','gateway-v1']],['?delivery=legacy',['story','default','legacy']]]){
   const r=await fetch(base+'/api/v1/stories/story/playback'+query);
   assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');assert.deepEqual(calls.at(-1),args);await r.json();
  }
  for(const query of ['?delivery=','?delivery=GATEWAY-V1','?delivery=gateway-v1&delivery=legacy','?delivery=gateway-v1&delivery=gateway-v1','?quality=evil&delivery=gateway-v1']){
   const r=await fetch(base+'/api/v1/stories/story/playback'+query);assert.equal(r.status,400);await r.json();
  }
  assert.equal(calls.length,4);
  const preview=base+'/internal/v1/stories/story/media/preview';
  let r=await fetch(preview+'?delivery=gateway-v1');assert.equal(r.status,401);await r.json();
  r=await fetch(preview,{headers:{Authorization:'Bearer '+'ab'.repeat(32)}});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');await r.json();assert.deepEqual(calls.at(-1),['story']);
 }finally{if(app)await app.close();for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
});
