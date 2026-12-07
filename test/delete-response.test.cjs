const {test}=require('node:test');
const assert=require('node:assert/strict');
const {CloudflareMediaClient}=require('../dist/media/cloudflare');
const config={accountId:'a'.repeat(32),streamToken:'s',imagesToken:'i'};
const client=(body,status=200)=>new CloudflareMediaClient(config,async()=>new Response(body,{status}));
test('Stream DELETE accepts empty HTTP 200 and 204',async()=>{
 for(const [body,status] of [[null,200],['',200],['  ',200],[null,204]])await client(body,status).deleteAsset('VIDEO','asset1');
});
test('DELETE accepts successful JSON envelope',async()=>await client(JSON.stringify({success:true,result:null})).deleteAsset('VIDEO','asset1'));
test('DELETE rejects malformed nonempty responses and API failures',async()=>{
 for(const body of ['unexpected HTML',JSON.stringify({success:false,result:null})])await assert.rejects(()=>client(body).deleteAsset('VIDEO','asset1'));
 await assert.rejects(()=>client('',403).deleteAsset('VIDEO','asset1'),e=>e.status===403);
});
test('read endpoints still reject empty HTTP 200',async()=>await assert.rejects(()=>client('').verifyStream(),/invalid response/));
test('already absent asset is idempotent',async()=>await client('',404).deleteAsset('VIDEO','asset1'));
