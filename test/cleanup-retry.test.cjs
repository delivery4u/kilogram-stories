const {test}=require('node:test');
const assert=require('node:assert/strict');
const {deleteWithRetry}=require('../scripts/cleanup-media-test.cjs');
const {CloudflareError}=require('../dist/media/cloudflare');
test('retry transient provider deletion with bounded backoff',async()=>{
 let count=0;const delays=[];
 await deleteWithRetry({deleteAsset:async()=>{if(++count<3)throw new CloudflareError('stream',409,'request rejected');}},'VIDEO','a',async ms=>delays.push(ms));
 assert.equal(count,3);assert.deepEqual(delays,[1500,3000]);
});
test('do not retry forbidden deletion',async()=>{
 let count=0;
 await assert.rejects(()=>deleteWithRetry({deleteAsset:async()=>{count++;throw new CloudflareError('stream',403,'request rejected');}},'VIDEO','a',async()=>assert.fail()));
 assert.equal(count,1);
});
test('retry limit is four attempts',async()=>{
 let count=0;
 await assert.rejects(()=>deleteWithRetry({deleteAsset:async()=>{count++;throw new CloudflareError('stream',503,'request rejected');}},'VIDEO','a',async()=>{}));
 assert.equal(count,4);
});
