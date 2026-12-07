const {test}=require('node:test');
const assert=require('node:assert/strict');
const {inventory,smokeRecord}=require('../scripts/smoke-inventory.cjs');
const base={id:'a',title:'media-smoke-0123456789abcdef',createdBy:'media-live-smoke',channelId:'kilogram-official',status:'ARCHIVED',targetKind:null,targetId:null,media:null};
test('smoke inventory requires exact actor, title and channel',()=>{
 assert.ok(smokeRecord(base));
 for(const r of [{...base,title:'Kilogram START'},{...base,createdBy:'admin'},{...base,channelId:'other'},{...base,targetKind:'LISTING'}])assert.equal(smokeRecord(r),false);
});
test('inventory reports bound assets without revealing identifiers or deleting rows',async()=>{
 const r=await inventory({story:{findMany:async()=>[base,{...base,id:'b',media:{kind:'VIDEO',providerAssetId:'private-id'}},{...base,id:'c',status:'DRAFT'}]}});
 assert.deepEqual(r.items.map(i=>i.classification),['ARCHIVED_NO_BOUND_ASSET','REVIEW_REQUIRED','REVIEW_REQUIRED']);
 assert.ok(!JSON.stringify(r).includes('private-id'));
});
