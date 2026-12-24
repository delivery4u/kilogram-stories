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
 assert.deepEqual(t.publicCtaDescriptor({id:'story',targetKind:'ARTICLE',targetId:article.id}),{cta:{version:2,kind:'ARTICLE',resolvePath:'/api/stories/story/cta'}});
});

test('editorial feed descriptor is independently versioned without exposing target identity',()=>{
 const descriptor=t.publicCtaDescriptor({id:'story',targetKind:'ARTICLE',targetId:article.id});
 assert.deepEqual(descriptor,{cta:{version:2,kind:'ARTICLE',resolvePath:'/api/stories/story/cta'}});
 assert.ok(!JSON.stringify(descriptor).includes(article.id));
 for(const source of ['LISTING','MANAGED','HUB']){
  assert.deepEqual(t.publicCtaDescriptor({id:'story',targetKind:source,targetId:'offer_1'}),{cta:{version:1,resolvePath:'/api/stories/story/cta'}});
 }
 assert.deepEqual(t.publicCtaDescriptor({id:'story',targetKind:'ARTICLE',targetId:'../unsafe'}),{});
 assert.deepEqual(t.publicCtaDescriptor({id:'story',targetKind:null,targetId:null}),{});
});
test('mixed public feed projects versioned actions while candidate contract and rollout remain unchanged',async()=>{
 const {StoriesCore}=require('../dist/stories/core');
 const keys=['STORIES_LISTING_TARGETS_ENABLED','STORIES_ARTICLE_TARGETS_ENABLED','STORIES_PUBLIC_FEED_ENABLED'];
 const old=keys.map(key=>[key,process.env[key]]);
 const now=new Date('2026-12-23T12:00:00Z');
 const rows=[
  {id:'editorial',targetKind:'ARTICLE',targetId:article.id},
  {id:'offer',targetKind:'HUB',targetId:'private-id'},
  {id:'standalone',targetKind:null,targetId:null},
 ].map(x=>({...x,locale:'pl',media:{kind:'IMAGE',playbackUrl:'/api/v1/stories/'+x.id+'/playback'}}));
 try{
  for(const key of keys)process.env[key]='true';
  const core=new StoriesCore({story:{
   findMany:async q=>{assert.equal(q.where.status,'PUBLISHED');assert.equal(q.where.expiresAt.gt,now);return rows;},
   findFirst:async q=>{assert.equal(q.where.id,'editorial');assert.equal(q.where.expiresAt.gt,now);return {targetKind:'ARTICLE',targetId:article.id};},
  }});
  for(const locale of ['pl','en','ar','ru','all']){
   const {items}=await core.feed(locale,now);
   assert.deepEqual(items.map(x=>x.cta),[
    {version:2,kind:'ARTICLE',resolvePath:'/api/stories/editorial/cta'},
    {version:1,resolvePath:'/api/stories/offer/cta'},undefined,
   ]);
   assert.ok(items.every(x=>!('targetId' in x)&&!('targetKind' in x)));
  }
  assert.deepEqual(await core.ctaCandidate('editorial',now),article);
  process.env.STORIES_ARTICLE_TARGETS_ENABLED='false';
  assert.equal((await core.feed('all',now)).items[0].cta,undefined);
  await assert.rejects(()=>core.ctaCandidate('editorial',now),e=>e.getStatus()===404);
 }finally{for(const [key,value] of old)if(value===undefined)delete process.env[key];else process.env[key]=value;}
});
