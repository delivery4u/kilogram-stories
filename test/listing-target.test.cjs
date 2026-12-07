const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseVerifiedTarget,assertDraftBinding,publicationTargetWhere,activeStoryWhere,publicCtaDescriptor}=require('../dist/stories/listing-target');
const {StoriesCore}=require('../dist/stories/core');
const {draftInput,publishInput,StoriesAdminController}=require('../dist/stories/admin.controller');
const target={version:1,source:'MANAGED',id:'offer_1'};
const enabled={STORIES_LISTING_TARGETS_ENABLED:'true'};
const now=new Date('2026-12-07T22:00:00Z');
async function withEnv(flags,fn){
 const keys=['STORIES_LISTING_TARGETS_ENABLED','STORIES_PUBLIC_FEED_ENABLED'];
 const old=keys.map(k=>[k,process.env[k]]);
 try{for(const k of keys){if(flags[k]===undefined)delete process.env[k];else process.env[k]=flags[k];}await fn();}
 finally{for(const [k,v] of old){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
}
test('verified target contract is strictly typed and bounded',()=>{
 for(const source of ['LISTING','MANAGED','HUB'])assert.deepEqual(parseVerifiedTarget({...target,source}),{...target,source});
 for(const v of [null,[],{...target,source:'PROFILE'},{...target,source:'ARTICLE'},{...target,id:'../id'},{...target,id:'https://example.com'},{...target,id:'x'.repeat(129)},{...target,version:2},{...target,phone:'private'}])assert.throws(()=>parseVerifiedTarget(v));
 assert.equal(parseVerifiedTarget(undefined),undefined);
});
test('draft binding requires enabled feature and exact verified target',()=>{
 assert.doesNotThrow(()=>assertDraftBinding({},{}));
 const input={targetKind:'MANAGED',targetId:'offer_1',verifiedTarget:target};
 assert.doesNotThrow(()=>assertDraftBinding(input,enabled));
 assert.throws(()=>assertDraftBinding(input,{}),e=>e.getStatus()===404);
 for(const x of [{...input,verifiedTarget:undefined},{...input,targetId:'different'},{...input,targetKind:'HUB'},{verifiedTarget:target}])assert.throws(()=>assertDraftBinding(x,enabled),e=>e.getStatus()===409);
});
test('internal DTO accepts assertion but rejects unsafe or extra metadata',()=>{
 const b={channelId:'kilogram-official',locale:'pl',targetKind:'MANAGED',targetId:'offer_1',verifiedTarget:target};
 assert.deepEqual(draftInput(b).verifiedTarget,target);
 assert.deepEqual(publishInput({revision:2,verifiedTarget:target}).verifiedTarget,target);
 assert.throws(()=>publishInput({revision:2,verifiedTarget:{...target,url:'https://evil.example'}}));
 assert.throws(()=>draftInput({...b,actorId:'fake'}));
});
test('linked draft cannot reach database without exact assertion',async()=>withEnv(enabled,async()=>{
 const core=new StoriesCore({$transaction:async()=>assert.fail('unverified draft reached DB')});
 await assert.rejects(()=>core.createDraft('admin',{channelId:'kilogram-official',locale:'pl',targetKind:'MANAGED',targetId:'offer_1'}),e=>e.getStatus()===409);
}));
test('verified draft persists only typed source and id, not assertion',async()=>withEnv(enabled,async()=>{
 const db={$transaction:async f=>f({storyChannel:{findUnique:async()=>({id:'kilogram-official',enabled:true})},story:{create:async q=>q.data}})};
 const r=await new StoriesCore(db).createDraft('admin',{channelId:'kilogram-official',locale:'pl',targetKind:'MANAGED',targetId:'offer_1',verifiedTarget:target});
 assert.equal(r.targetKind,'MANAGED');assert.equal(r.targetId,'offer_1');assert.equal(r.verifiedTarget,undefined);assert.equal(r.createdBy,'admin');
}));
test('publication fence matches target source, id and revision exactly',async()=>withEnv(enabled,async()=>{
 assert.deepEqual(publicationTargetWhere(),{targetKind:null,targetId:null});
 assert.deepEqual(publicationTargetWhere(target),{targetKind:'MANAGED',targetId:'offer_1'});
 assert.throws(()=>publicationTargetWhere(target,{}),e=>e.getStatus()===404);
 const tx={story:{updateMany:async q=>{assert.equal(q.where.targetKind,'MANAGED');assert.equal(q.where.targetId,'offer_1');assert.equal(q.where.revision,3);assert.equal(q.where.status,'DRAFT');assert.equal(q.where.media.is.status,'READY');return {count:0};}}};
 await assert.rejects(()=>new StoriesCore({$transaction:async f=>f(tx)}).publish('admin','s',3,undefined,24,target),e=>e.getStatus()===409);
}));
test('successful linked publication audits only the matched verified command',async()=>withEnv(enabled,async()=>{
 let audited=false;
 const tx={story:{updateMany:async q=>{assert.equal(q.where.targetId,target.id);return {count:1};},findUniqueOrThrow:async()=>({id:'s',targetKind:'MANAGED'})},storyAuditLog:{create:async q=>{assert.equal(q.data.action,'PUBLISH');audited=true;}}};
 assert.deepEqual(await new StoriesCore({$transaction:async f=>f(tx)}).publish('admin','s',3,undefined,24,target),{id:'s',targetKind:'MANAGED'});assert.ok(audited);
}));
test('shared public visibility excludes unsupported kinds and hides linked stories when disabled',()=>{
 assert.equal(activeStoryWhere(now,{}).targetKind,null);
 const w=activeStoryWhere(now,enabled);
 assert.deepEqual(w.OR,[{targetKind:null,targetId:null},{targetKind:{in:['LISTING','MANAGED','HUB']},targetId:{not:null}}]);
 assert.equal(w.publishAt.lte,now);assert.equal(w.expiresAt.gt,now);assert.equal(w.media.is.status,'READY');
});
test('feed projects only CTA resolver path, never target id or other private fields',async()=>withEnv(enabled,async()=>{
 const core=new StoriesCore({story:{findMany:async q=>{assert.equal(q.select.createdBy,undefined);assert.equal(q.select.targetId,true);return [{id:'s',title:'Title',targetKind:'HUB',targetId:'private-id',media:{kind:'IMAGE',playbackUrl:'/playback'}},{id:'standalone',targetKind:null,targetId:null}];}}});
 const r=await core.feed('pl',now);
 assert.deepEqual(r.items[0].cta,{version:1,resolvePath:'/api/stories/s/cta'});
 assert.ok(!JSON.stringify(r).includes('private-id'));assert.equal(r.items[1].cta,undefined);
 assert.deepEqual(publicCtaDescriptor({id:'s',targetKind:'PROFILE',targetId:'id'}),{});
}));
test('internal CTA candidate is gated by feed and listing flags',async()=>withEnv(enabled,async()=>{
 const core=new StoriesCore({story:{findFirst:async()=>assert.fail('feed disabled')}});
 await assert.rejects(()=>core.ctaCandidate('s',now),e=>e.getStatus()===404);
}));
test('CTA candidate reads only active verified linked stories and returns typed identity',async()=>withEnv({...enabled,STORIES_PUBLIC_FEED_ENABLED:'true'},async()=>{
 const core=new StoriesCore({story:{findFirst:async q=>{assert.equal(q.where.id,'s');assert.equal(q.where.status,'PUBLISHED');assert.equal(q.where.publishAt.lte,now);assert.equal(q.where.expiresAt.gt,now);assert.equal(q.where.channel.enabled,true);assert.equal(q.where.media.is.status,'READY');assert.deepEqual(q.select,{targetKind:true,targetId:true});return {targetKind:'HUB',targetId:'offer1'};}}});
 assert.deepEqual(await core.ctaCandidate('s',now),{version:1,source:'HUB',id:'offer1'});
 await assert.rejects(()=>new StoriesCore({story:{findFirst:async()=>null}}).ctaCandidate('s',now),e=>e.getStatus()===404);
}));
test('internal target lookup is draft-only and rejects malformed actor or ID',async()=>{
 const core=new StoriesCore({story:{findFirst:async q=>{assert.deepEqual(q.where,{id:'s',status:'DRAFT'});assert.deepEqual(q.select,{revision:true,targetKind:true,targetId:true});return {revision:2,targetKind:'MANAGED',targetId:'offer_1'};}}});
 const c=new StoriesAdminController(core,{});
 assert.deepEqual(await c.draftTarget('admin','s'),{revision:2,targetKind:'MANAGED',targetId:'offer_1'});
 assert.throws(()=>c.draftTarget(undefined,'s'));assert.throws(()=>c.draftTarget('admin','../s'));
});
