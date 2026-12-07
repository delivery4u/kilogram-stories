const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHmac}=require('node:crypto');
const {signedImageUrl,publicPlaybackExpiry}=require('../dist/media/playback');
const {CloudflareMediaClient}=require('../dist/media/cloudflare');
const config={imagesHash:'hash',imagesVariant:'stories',imagesSigningKey:'test-key',accountId:'a'.repeat(32),streamToken:'secret'};
test('image URL signature is path and expiry bound',()=>{
 const exp=Math.floor(Date.now()/1000)+300;
 const u=new URL(signedImageUrl(config,'asset1',exp));
 assert.equal(u.hostname,'imagedelivery.net');
 assert.equal(u.searchParams.get('sig'),createHmac('sha256','test-key').update('/hash/asset1/stories?exp='+exp).digest('hex'));
 assert.throws(()=>signedImageUrl(config,'../x',exp));
});
test('public expiry capped at five minutes and story expiry',()=>{
 const now=Date.now();assert.equal(publicPlaybackExpiry(new Date(now+3600000),now),Math.floor(now/1000)+300);
 assert.equal(publicPlaybackExpiry(new Date(now+60000),now),Math.floor((now+60000)/1000));
 assert.throws(()=>publicPlaybackExpiry(new Date(now-1),now));
});
test('Stream token requests explicit expiry and validates result',async()=>{
 const exp=Math.floor(Date.now()/1000)+300;
 const c=new CloudflareMediaClient(config,async(url,init)=>{assert.ok(url.endsWith('/stream/asset1/token'));assert.equal(init.method,'POST');assert.equal(JSON.parse(init.body).exp,exp);return new Response(JSON.stringify({success:true,result:{token:'abc.def.ghi'}}));});
 assert.equal(await c.streamPlaybackToken('asset1',exp),'abc.def.ghi');
});
test('Stream token rejects malformed response',async()=>{
 const c=new CloudflareMediaClient(config,async()=>new Response(JSON.stringify({success:true,result:{token:'https://evil.example'}})));
 await assert.rejects(()=>c.streamPlaybackToken('asset1',Math.floor(Date.now()/1000)+300));
});
