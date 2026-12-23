const test=require('node:test');
const assert=require('node:assert/strict');
const t=require('../dist/stories/listing-target.js');
const article={version:1,source:'ARTICLE',id:'what-is-kilogram'};
const on={STORIES_ARTICLE_TARGETS_ENABLED:'true'};
const listing={STORIES_LISTING_TARGETS_ENABLED:'true'};
test('article targets default off and independently gated',()=>{
 assert.throws(()=>t.assertDraftBinding({targetKind:'ARTICLE',targetId:article.id,verifiedTarget:article},{}));
 assert.throws(()=>t.publicationTargetWhere(article,listing));
 assert.deepEqual(t.publicTargetWhere({}),{targetKind:null,targetId:null});
 assert.deepEqual(t.enabledTargetSources(on),['ARTICLE']);
 assert.deepEqual(t.enabledTargetSources({...on,...listing}),['LISTING','MANAGED','HUB','ARTICLE']);
});
test('article requires exact trusted binding and canonical slug',()=>{
 const input={targetKind:'ARTICLE',targetId:article.id,verifiedTarget:article};
 assert.doesNotThrow(()=>t.assertDraftBinding(input,on));
 assert.throws(()=>t.assertDraftBinding({...input,targetId:'different'},on));
 assert.throws(()=>t.assertDraftBinding({...input,verifiedTarget:undefined},on));
 for(const id of ['https://evil.example','../test','a/b','A','a--b','a'.repeat(129)])assert.throws(()=>t.parseVerifiedTarget({...article,id}));
 assert.deepEqual(t.publicationTargetWhere(article,on),{targetKind:'ARTICLE',targetId:article.id});
 assert.deepEqual(t.publicCtaDescriptor({id:'story',targetKind:'ARTICLE',targetId:article.id}),{cta:{version:1,resolvePath:'/api/stories/story/cta'}});
});
