const {test}=require('node:test');
const assert=require('node:assert/strict');
const {effectiveStatus,publicationWindow,isLocale}=require('../dist/stories/lifecycle');
const {StoriesCore}=require('../dist/stories/core');
const {StoriesFeedController}=require('../dist/stories/feed.controller');
const now=new Date('2026-12-07T12:00:00Z');
const start=new Date(now.getTime()+3600000);
const end=new Date(now.getTime()+7200000);
test('derived schedule and expiry at exact boundaries',()=>{
 const s={status:'PUBLISHED',publishAt:start,expiresAt:end};
 assert.equal(effectiveStatus(s,now),'SCHEDULED');
 assert.equal(effectiveStatus(s,start),'PUBLISHED');
 assert.equal(effectiveStatus(s,end),'EXPIRED');
 assert.equal(effectiveStatus({...s,status:'WITHDRAWN'},start),'WITHDRAWN');
});
test('default 24h and bounded window',()=>{
 assert.equal(publicationWindow(now).expiresAt.getTime()-now.getTime(),86400000);
 for(const h of [0,169,1.5,NaN]) assert.throws(()=>publicationWindow(now,now,h));
 assert.throws(()=>publicationWindow(now,new Date(now.getTime()-1)));
});
test('four locales only',()=>{for(const l of ['pl','en','ar','ru'])assert.ok(isLocale(l));for(const l of ['PL','de',null,[]])assert.equal(isLocale(l),false);});
test('feed filters standalone visibility and projects public fields with listing flag off',async()=>{
 const before=process.env.STORIES_LISTING_TARGETS_ENABLED;
 try{
  delete process.env.STORIES_LISTING_TARGETS_ENABLED;
  const core=new StoriesCore({story:{findMany:async q=>{assert.equal(q.where.status,'PUBLISHED');assert.equal(q.where.targetKind,null);assert.equal(q.where.targetId,null);assert.equal(q.where.publishAt.lte,now);assert.equal(q.where.expiresAt.gt,now);assert.equal(q.where.channel.enabled,true);assert.equal(q.where.media.is.status,'READY');assert.equal(q.take,100);assert.equal(q.select.createdBy,undefined);return [];}}});
  assert.deepEqual(await core.feed('ar',now),{items:[]});
  await assert.rejects(()=>core.feed('de',now),e=>e.getStatus()===400);
 }finally{if(before===undefined)delete process.env.STORIES_LISTING_TARGETS_ENABLED;else process.env.STORIES_LISTING_TARGETS_ENABLED=before;}
});
test('feed disabled by default',()=>{
 const before=process.env.STORIES_PUBLIC_FEED_ENABLED;
 try {delete process.env.STORIES_PUBLIC_FEED_ENABLED;assert.throws(()=>new StoriesFeedController({}).feed(),e=>e.getStatus()===404);}
 finally {if(before===undefined)delete process.env.STORIES_PUBLIC_FEED_ENABLED;else process.env.STORIES_PUBLIC_FEED_ENABLED=before;}
});
test('publish checks revision, ready media, enabled channel and blocks unvalidated CTA',async()=>{
 const tx={story:{updateMany:async q=>{assert.equal(q.where.revision,3);assert.equal(q.where.status,'DRAFT');assert.equal(q.where.targetKind,null);assert.equal(q.where.media.is.status,'READY');return {count:0};}}};
 const core=new StoriesCore({$transaction:async f=>f(tx)});
 await assert.rejects(()=>core.publish('admin','id',3),e=>e.getStatus()===409);
});
test('successful publish records audit in transaction',async()=>{
 let audited=false;
 const tx={story:{updateMany:async()=>({count:1}),findUniqueOrThrow:async()=>({id:'s'})},storyAuditLog:{create:async q=>{assert.equal(q.data.actorId,'admin');assert.equal(q.data.action,'PUBLISH');audited=true;}}};
 const core=new StoriesCore({$transaction:async f=>f(tx)});
 assert.deepEqual(await core.publish('admin','s',0),{id:'s'});assert.ok(audited);
});
test('withdraw guards stale revisions',async()=>{
 const core=new StoriesCore({$transaction:async f=>f({story:{updateMany:async q=>{assert.equal(q.where.status,'PUBLISHED');return {count:0};}}})});
 await assert.rejects(()=>core.withdraw('admin','s',1),e=>e.getStatus()===409);
});
