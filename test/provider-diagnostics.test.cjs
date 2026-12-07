const {test}=require('node:test');
const assert=require('node:assert/strict');
const {CloudflareMediaClient}=require('../dist/media/cloudflare');
const config={accountId:'a'.repeat(32),streamToken:'secret',maxVideoDurationSeconds:60};
test('provider rejection exposes numeric codes only',async()=>{
 const client=new CloudflareMediaClient(config,async()=>new Response(JSON.stringify({success:false,errors:[{code:10000,message:'secret token or url'},{code:'bad'}]}),{status:403}));
 await assert.rejects(()=>client.createUpload('VIDEO',new Date()),e=>e.status===403&&e.codes[0]===10000&&e.message.includes('codes=10000')&&!e.message.includes('secret'));
});
test('non-json upstream failure preserves status',async()=>{
 const client=new CloudflareMediaClient(config,async()=>new Response('private upstream body',{status:503}));
 await assert.rejects(()=>client.createUpload('VIDEO',new Date()),e=>e.status===503&&!e.message.includes('private'));
});
test('unexpected upload hostname rejected without exposing URL',async()=>{
 const client=new CloudflareMediaClient(config,async()=>new Response(JSON.stringify({success:true,result:{uid:'asset1',uploadURL:'https://example.com/secret'}})));
 await assert.rejects(()=>client.createUpload('VIDEO',new Date()),e=>e.message.includes('unexpected upload host')&&!e.message.includes('secret'));
});
