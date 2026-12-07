const {test}=require('node:test');const assert=require('node:assert/strict');
const {cleanupTestDraft}=require('../scripts/cleanup-media-test.cjs');
test('retry cleanup of archived smoke draft',async()=>{
 let removed=false,updated=false;
 const db={story:{findUnique:async()=>({createdBy:'media-live-smoke',title:'media-smoke-x',status:'ARCHIVED',media:{id:'m',kind:'VIDEO',providerAssetId:'a'}})},storyMedia:{updateMany:async x=>{assert.equal(x.data.providerAssetId,null);updated=true;return {count:1};}}};
 await cleanupTestDraft(db,{deleteAsset:async(k,id)=>{assert.equal(id,'a');removed=true;}},'s');assert.ok(removed&&updated);
});
test('cleanup refuses non-smoke or published stories',async()=>{
 for(const row of [{createdBy:'other',title:'media-smoke-x',status:'ARCHIVED'},{createdBy:'media-live-smoke',title:'media-smoke-x',status:'PUBLISHED'}]){
  await assert.rejects(()=>cleanupTestDraft({story:{findUnique:async()=>row}},{deleteAsset:async()=>assert.fail()},'s'));
 }
});
