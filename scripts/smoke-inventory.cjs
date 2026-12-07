// Read-only inventory of exactly identified smoke records. Never deletes database or CDN assets.
const {PrismaClient}=require('@prisma/client');
function smokeRecord(row){
 return row.channelId==='kilogram-official'&&!row.targetKind&&!row.targetId&&(
 (row.createdBy==='runtime-smoke'&&/^runtime-smoke-[a-f0-9]{16}$/.test(row.title||''))||
 (row.createdBy==='media-live-smoke'&&/^media-smoke-[a-f0-9]{16}$/.test(row.title||'')));
}
async function inventory(db){
 const rows=await db.story.findMany({where:{channelId:'kilogram-official',createdBy:{in:['runtime-smoke','media-live-smoke']}},select:{id:true,title:true,status:true,createdBy:true,channelId:true,targetKind:true,targetId:true,createdAt:true,media:{select:{kind:true,status:true,providerAssetId:true}}},orderBy:{createdAt:'desc'},take:501});
 return {truncated:rows.length>500,items:rows.slice(0,500).filter(smokeRecord).map(r=>({id:r.id,title:r.title,status:r.status,createdAt:r.createdAt,kind:r.media?.kind??null,providerAssetPresent:!!r.media?.providerAssetId,classification:r.status==='ARCHIVED'&&!r.media?.providerAssetId?'ARCHIVED_NO_BOUND_ASSET':'REVIEW_REQUIRED'}))};
}
module.exports={inventory,smokeRecord};
if(require.main===module){
 const db=new PrismaClient();
 inventory(db).then(r=>console.log(JSON.stringify(r,null,2))).catch(()=>{console.error('Smoke inventory failed');process.exitCode=1;}).finally(()=>db.$disconnect());
}
