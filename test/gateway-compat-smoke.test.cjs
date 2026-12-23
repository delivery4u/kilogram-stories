const {test}=require('node:test');
const assert=require('node:assert/strict');
const {run}=require('../scripts/media-gateway-compat-smoke.cjs');
const now=1800000000000;
const exp=(now+120000)/1000;
const host='stories-media.kilogram.info';
const json=body=>new Response(JSON.stringify(body),{headers:{'cache-control':'private, no-store','content-type':'application/json'}});
function fixture(enabled,wrong=false){
 const calls=[],reports=[];
 const request=async url=>{
  calls.push(url);const u=new URL(url);
  if(u.pathname.endsWith('/feed'))return json({items:[{id:'story',publishAt:new Date(now-1000),expiresAt:new Date(now+240000),media:{kind:'IMAGE'}}]});
  if(u.searchParams.getAll('delivery').length===2)return new Response(null,{status:400});
  if(u.hostname===host)return new Response('abc',{headers:{'cache-control':'private, no-store','content-type':'image/png','content-length':'3','x-stories-media-cache':'HIT'}});
  const opt=u.searchParams.get('delivery')==='gateway-v1'||u.pathname.includes('/gateway-v1');
  const tier=u.searchParams.get('quality')||u.pathname.split('/').at(-1);
  const variant=({economy:'kgstory960',premium:'kgstory1280',hd:'kgstory1920'})[tier]||'kgstory1920';
  const base=enabled&&opt&&!wrong?'https://'+host+'/v1/image/asset/':'https://imagedelivery.net/hash/asset/';
  return json({kind:'IMAGE',playbackUrl:base+variant+'?exp='+exp+'&sig='+'a'.repeat(64),expiresAt:new Date(exp*1000)});
 };
 return {calls,reports,request,report:s=>reports.push(s),clock:()=>now};
}
test('compat smoke covers old and new routes without printing grants, and active mode checks actual image',async()=>{
 for(const mode of ['--disabled','--active']){
  const f=fixture(mode==='--active');await run({mode,...f});
  assert.equal(f.calls.length,mode==='--active'?13:12);
  assert.equal(f.calls.filter(u=>new URL(u).hostname===host).length,mode==='--active'?1:0);
  assert.ok(f.reports.every(s=>!s.includes('sig=')&&!s.includes('asset')));
 }
});
test('api-only does not contact WEB; wrong enabled host fails rather than falling back',async()=>{
 const f=fixture(false);await run({mode:'--disabled',apiOnly:true,...f});
 assert.ok(f.calls.every(url=>url.startsWith('https://stories-api.kilogram.info/')));
 const bad=fixture(true,true);await assert.rejects(run({mode:'--active',...bad}));assert.equal(bad.calls.length,4);
});
test('no active image fails explicitly rather than passing',async()=>{
 await assert.rejects(run({mode:'--disabled',request:async()=>json({items:[]}),report:()=>{}}),/No eligible active IMAGE story/);
});
