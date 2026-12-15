const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');

// Isolated runtime: decorators and unused DB bindings are stubs. The query,
// projection, admission, locale checks and active-publication policy are real.
class BadRequestException extends Error {}
class NotFoundException extends Error {}
class ConflictException extends Error {}
class HttpException extends Error {}
const decorator=()=>()=>{};
const nest={Injectable:decorator,Controller:decorator,Get:decorator,Query:decorator,Header:decorator,BadRequestException,NotFoundException,ConflictException,HttpException};
const cache=new Map();
function load(relative){
 const file=path.resolve(__dirname,'..',relative);
 if(cache.has(file))return cache.get(file).exports;
 const compiled=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,experimentalDecorators:true},reportDiagnostics:true});
 assert.equal(compiled.diagnostics.length,0);
 const module={exports:{}};cache.set(file,module);
 new Function('module','exports','require',compiled.outputText)(module,module.exports,name=>{
  if(name==='@nestjs/common')return nest;
  if(name==='@prisma/client'||name==='../database')return {};
  if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name+'.ts'));
  return require(name);
 });
 return module.exports;
}
const {StoriesCore}=load('src/stories/core.ts');
const {StoriesFeedController}=load('src/stories/feed.controller.ts');
const {activeStoryWhere}=load('src/stories/listing-target.ts');
const {isLocale}=load('src/stories/lifecycle.ts');
const now=new Date('2026-12-15T12:00:00Z');
const activeRow=(locale,id)=>({id,locale,title:id,publishAt:new Date(now-1000),expiresAt:new Date(+now+60000),targetKind:'HUB',targetId:'private-id',channel:{key:'kilogram-official',kind:'OFFICIAL'},media:{kind:'IMAGE',playbackUrl:`/api/v1/stories/${id}/playback`,width:1080,height:1920,durationSeconds:null}});
function fixture(rows=[]){
 const calls=[];
 const core=new StoriesCore({story:{findMany:async query=>{calls.push(query);return rows;}}});
 return {core,calls};
}
async function flag(name,value,fn){
 const previous=process.env[name];process.env[name]=value;
 try{return await fn();}finally{if(previous===undefined)delete process.env[name];else process.env[name]=previous;}
}
test('all uses one bounded query, same active policy, actual locales and public-only projection',()=>flag('STORIES_LISTING_TARGETS_ENABLED','true',async()=>{
 const {core,calls}=fixture([activeRow('ru','r'),activeRow('pl','p'),activeRow('en','e'),activeRow('ar','a')]);
 const result=await core.feed('all',now);
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0].where,{locale:{in:['pl','en','ar','ru']},...activeStoryWhere(now)});
 assert.equal(calls[0].where.status,'PUBLISHED');assert.deepEqual(calls[0].where.channel,{enabled:true});assert.equal(calls[0].where.media.is.status,'READY');
 assert.equal(calls[0].take,100);assert.deepEqual(calls[0].orderBy,[{channel:{position:'asc'}},{publishAt:'desc'},{id:'asc'}]);
 assert.deepEqual(result.items.map(x=>[x.id,x.locale]),[['r','ru'],['p','pl'],['e','en'],['a','ar']]);
 assert.equal(result.items[0].media.orientation,'PORTRAIT');assert.equal(result.items[0].cta.resolvePath,'/api/stories/r/cta');
 assert.ok(!JSON.stringify(result).includes('private-id'));assert.ok(!JSON.stringify(result).includes('targetKind'));
}));
test('four exact locale feeds remain unchanged; all cannot become a draft language',async()=>{
 const {core,calls}=fixture();
 for(const locale of ['pl','en','ar','ru']){await core.feed(locale,now);assert.deepEqual(calls.at(-1).where,{locale,...activeStoryWhere(now)});}
 assert.equal(isLocale('all'),false);assert.equal(calls.length,4);
 for(const bad of ['ALL','de','../all',['pl','all'],null])await assert.rejects(core.feed(bad,now),BadRequestException);
 assert.equal(calls.length,4);
});
test('global feed remains gated by the public feed flag and strict controller validation',async()=>{
 const calls=[];const controller=new StoriesFeedController({feed:async scope=>{calls.push(scope);return {items:[]};}});
 await flag('STORIES_PUBLIC_FEED_ENABLED','false',async()=>assert.throws(()=>controller.feed('all'),NotFoundException));
 await flag('STORIES_PUBLIC_FEED_ENABLED','true',async()=>{
  assert.deepEqual(await controller.feed('all'),{items:[]});await controller.feed();await controller.feed('ru');
  for(const scope of ['ALL','de','../all',['pl','all']])assert.throws(()=>controller.feed(scope),BadRequestException);
 });assert.deepEqual(calls,['all','pl','ru']);
});
test('listing targets disabled retains the neutral-only policy in global feed',()=>flag('STORIES_LISTING_TARGETS_ENABLED','false',async()=>{
 const {core,calls}=fixture([{...activeRow('pl','neutral'),targetKind:null,targetId:null}]);
 const result=await core.feed('all',now);assert.equal(calls[0].where.targetKind,null);assert.equal(calls[0].where.targetId,null);assert.equal(result.items[0].cta,undefined);
}));
