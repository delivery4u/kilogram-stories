// Explicit retry for archived/draft smoke records only. Never deletes unrelated media.
const {PrismaClient}=require('@prisma/client');
const {readMediaConfig}=require('../dist/media/config');
const {CloudflareMediaClient,CloudflareError}=require('../dist/media/cloudflare');
async function cleanupTestDraft(db,client,id){
 const row=await db.story.findUnique({where:{id},include:{media:true}});
 if(!row||row.createdBy!=='media-live-smoke'||!row.title?.startsWith('media-smoke-')||!['DRAFT','ARCHIVED'].includes(row.status))throw Error('Not a smoke-test draft');
 if(row.status==='DRAFT'){
  const changed=await db.story.updateMany({where:{id,status:'DRAFT',revision:row.revision},data:{status:'ARCHIVED',revision:{increment:1}}});
  if(changed.count!==1)throw Error('Draft changed');
 }
 if(row.media?.providerAssetId){
  await client.deleteAsset(row.media.kind,row.media.providerAssetId);
  await db.storyMedia.updateMany({where:{id:row.media.id,providerAssetId:row.media.providerAssetId},data:{status:'FAILED',verifiedAt:null,playbackUrl:null,provider:null,providerAssetId:null}});
 }
}
module.exports={cleanupTestDraft};
if(require.main===module){
 (async()=>{const id=process.argv[2];if(!id||!/^[a-f0-9-]{36}$/.test(id))throw Error('Specify exact smoke draft UUID');
 const config=readMediaConfig(process.env,true);const db=new PrismaClient();
 try{await cleanupTestDraft(db,new CloudflareMediaClient(config),id);console.log('Smoke draft cleanup PASS');}finally{await db.$disconnect();}
 })().catch(e=>{console.error(e instanceof CloudflareError?e.message:'Smoke cleanup failed; inspect selected draft');process.exitCode=1;});
}
