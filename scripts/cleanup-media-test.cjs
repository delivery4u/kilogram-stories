// Explicit retry for archived/draft smoke records only. Never deletes unrelated media.
const {PrismaClient}=require('@prisma/client');
const {readMediaConfig}=require('../dist/media/config');
const {CloudflareMediaClient,CloudflareError}=require('../dist/media/cloudflare');
const {setTimeout:sleep}=require('node:timers/promises');
async function deleteWithRetry(client,kind,id,pause=sleep){
 for(let attempt=0;;attempt++){
  try{return await client.deleteAsset(kind,id);}
  catch(e){
   if(!(e instanceof CloudflareError)||![0,409,423,429,500,502,503,504].includes(e.status)||attempt>=3)throw e;
   await pause([1500,3000,6000][attempt]);
  }
 }
}
async function cleanupTestDraft(db,client,id){
 const row=await db.story.findUnique({where:{id},include:{media:true}});
 if(!row||row.createdBy!=='media-live-smoke'||!row.title?.startsWith('media-smoke-')||!['DRAFT','ARCHIVED'].includes(row.status))throw Error('Not a smoke-test draft');
 if(row.status==='DRAFT'){
  await db.$transaction(async tx=>{
   const changed=await tx.story.updateMany({where:{id,status:'DRAFT',revision:row.revision},data:{status:'ARCHIVED',revision:{increment:1}}});
   if(changed.count!==1)throw Error('Draft changed');
   await tx.storyAuditLog.create({data:{storyId:id,actorId:'media-live-smoke',action:'ARCHIVED'}});
  });
 }
 if(row.media?.providerAssetId){
  await deleteWithRetry(client,row.media.kind,row.media.providerAssetId);
  const changed=await db.storyMedia.updateMany({where:{id:row.media.id,providerAssetId:row.media.providerAssetId},data:{status:'FAILED',verifiedAt:null,playbackUrl:null,provider:null,providerAssetId:null}});
  if(changed.count!==1)throw Error('Media changed during cleanup');
 }
}
module.exports={cleanupTestDraft,deleteWithRetry};
if(require.main===module){
 (async()=>{const id=process.argv[2];if(!id||!/^[a-f0-9-]{36}$/.test(id))throw Error('Specify exact smoke draft UUID');
 const config=readMediaConfig(process.env,true);const db=new PrismaClient();
 try{await cleanupTestDraft(db,new CloudflareMediaClient(config),id);console.log('Smoke draft cleanup PASS');}finally{await db.$disconnect();}
 })().catch(e=>{console.error(e instanceof CloudflareError?e.message:'Smoke cleanup failed; inspect selected draft');process.exitCode=1;});
}
