import { BadGatewayException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { StoriesDatabase } from '../database';
import { readMediaConfig } from './config';
import { CloudflareMediaClient } from './cloudflare';
@Injectable()
export class MediaReadinessService{
  constructor(private readonly db:StoriesDatabase){}
  async refresh(actorId:string,storyId:string,expectedRevision:number){
    const config=readMediaConfig(process.env);
    if(!config)throw new NotFoundException();
    const row=await this.db.story.findUnique({where:{id:storyId},include:{media:true}});
    if(!row||row.status!=='DRAFT'||row.revision!==expectedRevision||!row.media?.providerAssetId||!row.media.provider)throw new ConflictException('Draft or media unavailable');
    const media=row.media;
    if(media.status==='FAILED')throw new ConflictException('Media failed; replacement required');
    if(media.provider!==(media.kind==='IMAGE'?'CLOUDFLARE_IMAGES':'CLOUDFLARE_STREAM'))throw new ConflictException('Media provider mismatch');
    let inspected;
    try{inspected=await new CloudflareMediaClient(config).inspectAsset(media.kind,media.providerAssetId!);}
    catch{throw new BadGatewayException('Media readiness could not be verified');}
    // This delta records verification without setting READY: publication requires signed playback integration.
    if(inspected.state==='PENDING')return {state:'PENDING',revision:expectedRevision};
    return this.db.$transaction(async tx=>{
      const changed=await tx.story.updateMany({where:{id:storyId,status:'DRAFT',revision:expectedRevision},data:{revision:{increment:1}}});
      if(changed.count!==1)throw new ConflictException('Draft changed');
      const updated=await tx.storyMedia.updateMany({where:{id:media.id,providerAssetId:media.providerAssetId,status:'PENDING'},data:inspected.state==='READY'?{verifiedAt:new Date(),durationSeconds:inspected.durationSeconds??null,width:inspected.width??null,height:inspected.height??null}:{status:'FAILED',verifiedAt:null,width:null,height:null,durationSeconds:null}});
      if(updated.count!==1)throw new ConflictException('Media changed');
      await tx.storyAuditLog.create({data:{storyId,actorId,action:inspected.state==='READY'?'MEDIA_PROVIDER_VERIFIED':'MEDIA_PROVIDER_FAILED'}});
      return {state:inspected.state==='READY'?'VERIFIED': 'FAILED',revision:expectedRevision+1};
    });
  }
}
