// Explicit local test with two user-selected, non-sensitive fixtures. No URLs or secrets printed.
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {spawn}=require('node:child_process');
const {setTimeout:sleep}=require('node:timers/promises');
const {readMediaConfig}=require('../dist/media/config');
const {CloudflareMediaClient}=require('../dist/media/cloudflare');
const {PrismaClient}=require('@prisma/client');
const token=randomBytes(32).toString('hex');
const base='http://127.0.0.1:3220';
const path='/internal/v1/stories';
const headers={Authorization:'Bearer '+token,'x-stories-actor':'media-live-smoke','Content-Type':'application/json'};
const drafts=[];
let child,db,client;
async function req(route,status,body){
 const r=await fetch(base+route,{headers,method:body===undefined?'GET':'POST',body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 if(r.status!==status){
  let diagnostic='';
  try{const b=await r.json();if(typeof b.diagnostic==='string'&&/^(Cloudflare (images|stream) [a-z A-Z;>_.-]+ \(HTTP \d{1,3}\)( codes=\d+(,\d+)*)?|local persistence or revision failure)$/.test(b.diagnostic))diagnostic='; '+b.diagnostic;}catch{}
  throw Error(route+' HTTP '+r.status+' expected '+status+diagnostic);
 }
 return r.json();
}
(async()=>{
 const [image,video]=process.argv.slice(2);
 if(!image||!video)throw Error('Usage: node --env-file=.env scripts/media-live-smoke.cjs test.png test.mp4');
 const config=readMediaConfig(process.env,true);
 client=new CloudflareMediaClient(config);db=new PrismaClient();
 const fixtures=[];
 for(const [kind,file,mime,max] of [['IMAGE',image,'image/png',config.maxImageBytes],['VIDEO',video,'video/mp4',config.maxVideoBytes]]){
  const stat=await fs.stat(file);if(!stat.isFile()||stat.size<1||stat.size>max)throw Error('Invalid fixture size');
  fixtures.push({kind,file,mime,bytes:await fs.readFile(file)});
 }
 child=spawn(process.execPath,['--env-file=.env','dist/main.js'],{env:{...process.env,PORT:'3220',STORIES_ADMIN_GATEWAY_ENABLED:'true',STORIES_GATEWAY_TOKEN:token,STORIES_MEDIA_ENABLED:'true',STORIES_PUBLIC_FEED_ENABLED:'true'},stdio:['ignore','inherit','inherit']});
 let ready=false;
 for(let i=0;i<40;i++){if(child.exitCode!==null)throw Error('Server exited');try{const r=await fetch(base+'/health/ready',{signal:AbortSignal.timeout(2000)});if(r.ok){ready=true;break;}}catch{}await sleep(500);}
 if(!ready)throw Error('Readiness timeout');
 for(const f of fixtures){
  const draft=await req(path+'/draft',201,{channelId:'kilogram-official',locale:'pl',title:'media-smoke-'+randomBytes(8).toString('hex')});drafts.push(draft.id);
  const grant=await req(path+'/'+draft.id+'/media/upload',201,{revision:0,kind:f.kind,bytes:f.bytes.length,mimeType:f.mime});
  const form=new FormData();form.set('file',new Blob([f.bytes],{type:f.mime}),f.kind==='IMAGE'?'test.png':'test.mp4');
  const uploaded=await fetch(grant.uploadUrl,{method:'POST',body:form,redirect:'error',signal:AbortSignal.timeout(120000)});
  if(!uploaded.ok)throw Error(f.kind+' upload HTTP '+uploaded.status);
  await uploaded.body?.cancel();
  console.log(f.kind+' direct upload PASS');
  let verified=false;
  for(let i=0;i<60;i++){
   const result=await req(path+'/'+draft.id+'/media/refresh',201,{revision:grant.revision});
   if(result.state==='FAILED')throw Error(f.kind+' provider rejected media');
   if(result.state==='VERIFIED'){verified=true;break;}await sleep(3000);
  }
  if(!verified)throw Error(f.kind+' readiness timeout');
  const row=await db.story.findUnique({where:{id:draft.id},include:{media:true}});
  assert.equal(row.media.status,'PENDING');assert.ok(row.media.verifiedAt);assert.equal(row.media.playbackUrl,null);
  await req(path+'/'+draft.id+'/publish',409,{revision:row.revision});
  const feed=await req('/api/v1/stories/feed?locale=pl',200);assert.ok(!feed.items.some(x=>x.id===draft.id));
  console.log(f.kind+' provider readiness and publication isolation PASS');
 }
 console.log('Media live checks PASS');
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(async()=>{
 for(const id of drafts){try{
  const row=await db.story.findUnique({where:{id},include:{media:true}});
  if(row?.status==='DRAFT'){
   await req(path+'/'+id+'/archive',201,{revision:row.revision});
   if(row.media?.providerAssetId){await client.deleteAsset(row.media.kind,row.media.providerAssetId);await db.storyMedia.update({where:{id:row.media.id},data:{status:'FAILED',verifiedAt:null}});}
  }
 }catch{console.error('Cleanup required for test draft '+id);process.exitCode=1;}}
 if(db)await db.$disconnect();if(child&&child.exitCode===null){child.kill('SIGTERM');}
 if(!process.exitCode)console.log('Media live smoke and cleanup PASS');
});
