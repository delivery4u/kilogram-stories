const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const {gatewayImageUrl}=require('../dist/media/gateway-signing');
const now=1797847200000, exp=1797847500;
const key='ab'.repeat(32);
const env={STORIES_MEDIA_GATEWAY_SIGNING_ENABLED:'true',STORIES_MEDIA_GATEWAY_HOSTNAME:'stories-media.kilogram.info',STORIES_MEDIA_GATEWAY_SIGNING_KEY:key};
test('gateway signing defaults off',()=>{
 assert.equal(gatewayImageUrl('id','kgstory960',exp,{},now),null);
 assert.equal(gatewayImageUrl('id','kgstory960',exp,{...env,STORIES_MEDIA_GATEWAY_SIGNING_ENABLED:'false'},now),null);
});
test('canonical wire contract for all variants',()=>{
 for(const variant of ['kgstory960','kgstory1280','kgstory1920']){
 const path='/v1/image/id/'+variant;
 const sig=createHmac('sha256',Buffer.from(key,'hex')).update(['kg-stories-media','v1','image-playback','GET','stories-media.kilogram.info',path,String(exp)].join('\n')).digest('hex');
 assert.equal(gatewayImageUrl('id',variant,exp,env,now),'https://stories-media.kilogram.info'+path+'?exp='+exp+'&sig='+sig);
 }
});
test('invalid configuration never falls back',()=>{
 for(const patch of [{STORIES_MEDIA_GATEWAY_SIGNING_KEY:''},{STORIES_MEDIA_GATEWAY_SIGNING_KEY:'AB'.repeat(32)},{STORIES_MEDIA_GATEWAY_HOSTNAME:'evil.example'},{STORIES_MEDIA_GATEWAY_SIGNING_ENABLED:'1'}])assert.throws(()=>gatewayImageUrl('id','kgstory960',exp,{...env,...patch},now));
});
test('invalid identity or expiry never signs',()=>{
 for(const [id,variant,e] of [['a/b','kgstory960',exp],['id','public',exp],['id','kgstory960',exp+1],['id','kgstory960',now/1000],['id','kgstory960',exp-0.5]])assert.throws(()=>gatewayImageUrl(id,variant,e,env,now));
});
