const {test}=require('node:test');
const assert=require('node:assert/strict');
const {CloudflareMediaClient}=require('../dist/media/cloudflare');
const config={accountId:'a'.repeat(32),imagesToken:'i',streamToken:'s',streamCode:'abc123',maxVideoDurationSeconds:60};
function setup(url,kind='VIDEO'){
 const calls=[];
 const client=new CloudflareMediaClient(config,async(path,init)=>{
  calls.push({path,method:init.method});
  if(init.method==='DELETE')return new Response(null,{status:204});
  return new Response(JSON.stringify({success:true,result:{[kind==='VIDEO'?'uid':'id']:'asset1',uploadURL:url}}));
 });
 return {client,calls};
}
test('Stream accepts exact provider upload hosts and own customer hosts',async()=>{
 for(const host of ['upload.videodelivery.net','upload.cloudflarestream.com','customer-abc123.cloudflarestream.com','customer-abc123.videodelivery.net']){
  const url='https://'+host+'/asset1?grant=private';
  const {client,calls}=setup(url);
  assert.equal((await client.createUpload('VIDEO',new Date())).uploadUrl,url);
  assert.equal(calls.length,1);
 }
});
test('Stream rejects foreign hosts, other customers, insecure URLs and credentials',async()=>{
 for(const url of ['https://customer-other.cloudflarestream.com/a','https://upload.cloudflarestream.com.evil.example/a','https://evil.example/a','http://upload.cloudflarestream.com/a','https://user:pass@upload.cloudflarestream.com/a','https://upload.cloudflarestream.com:8443/a','https://upload.cloudflarestream.com/a#secret']){
  const {client,calls}=setup(url);
  await assert.rejects(()=>client.createUpload('VIDEO',new Date()),/unexpected upload host/);
  assert.equal(calls[1].method,'DELETE');
  assert.ok(calls[1].path.endsWith('/stream/asset1'));
 }
});
test('Images host allowlist remains separate',async()=>{
 const {client}=setup('https://upload.cloudflarestream.com/a','IMAGE');
 await assert.rejects(()=>client.createUpload('IMAGE',new Date()),/unexpected upload host/);
});
test('rejected grant cleanup failure is surfaced without provider body',async()=>{
 const client=new CloudflareMediaClient(config,async(path,init)=>init.method==='DELETE'?new Response('private body',{status:500}):new Response(JSON.stringify({success:true,result:{uid:'asset1',uploadURL:'https://evil.example/a'}})));
 await assert.rejects(()=>client.createUpload('VIDEO',new Date()),e=>e.message.includes('cleanup failed')&&!e.message.includes('private body'));
});
