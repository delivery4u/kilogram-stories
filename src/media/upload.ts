import { BadRequestException, ConflictException, Injectable, NotFoundException, BadGatewayException, Logger } from '@nestjs/common';
import { StoriesDatabase } from '../database';
import { readMediaConfig, MediaConfig } from './config';
import { CloudflareMediaClient, CloudflareError } from './cloudflare';
import { objectBody, revision } from '../stories/admin.controller';

export function uploadInput(value:unknown,config:MediaConfig){
  const b=objectBody(value,['revision','kind','bytes','mimeType']);
  const kind=b.kind;
  if(kind!=='IMAGE'&&kind!=='VIDEO')throw new BadRequestException('Invalid media kind');
  const bytes=b.bytes;
  if(typeof bytes!=='number'||!Number.isSafeInteger(bytes)||bytes<1||bytes>(kind==='IMAGE'?config.maxImageBytes:config.maxVideoBytes))throw new BadRequestException('Invalid declared size');
  const mimeType=b.mimeType;
  if(typeof mimeType!=='string'||!(kind==='IMAGE'?['image/jpeg','image/png','image/webp']:['video/mp4','video/quicktime']).includes(mimeType))throw new BadRequestException('Invalid declared MIME');
  return {kind,bytes,mimeType,revision:revision(b.revision)} as const;
}
@Injectable()
export class MediaUploadService{
  private readonly logger=new Logger(MediaUploadService.name);
  constructor(private readonly db:StoriesDatabase){}
  async create(actorId:string,storyId:string,body:unknown){
    const config=readMediaConfig(process.env);
    if(!config)throw new NotFoundException();
    const input=uploadInput(body,config);
    // Reserve revision before external request. No second grant for a story already holding media.
    const reserved=await this.db.$transaction(async tx=>{
      const changed=await tx.story.updateMany({where:{id:storyId,status:'DRAFT',revision:input.revision,media:{is:null}},data:{revision:{increment:1}}});
      if(changed.count!==1)throw new ConflictException('Draft unavailable, media exists or revision changed');
      return tx.storyMedia.create({data:{storyId,kind:input.kind,declaredBytes:input.bytes,declaredMimeType:input.mimeType}});
    });
    const expiresAt=new Date(Date.now()+config.uploadTtlSeconds*1000);
    const client=new CloudflareMediaClient(config);
    let grant:Awaited<ReturnType<CloudflareMediaClient['createUpload']>>|undefined;
    try{
      grant=await client.createUpload(input.kind,expiresAt);
      const assetId=grant.assetId;
      await this.db.$transaction(async tx=>{
        const story=await tx.story.updateMany({where:{id:storyId,status:'DRAFT',revision:input.revision+1},data:{revision:{increment:1}}});
        if(story.count!==1)throw new ConflictException('Draft changed during upload provisioning');
        const media=await tx.storyMedia.updateMany({where:{id:reserved.id,status:'PENDING',provider:null},data:{provider:input.kind==='IMAGE'?'CLOUDFLARE_IMAGES':'CLOUDFLARE_STREAM',providerAssetId:assetId,uploadExpiresAt:expiresAt}});
        if(media.count!==1)throw new ConflictException('Media reservation changed');
        await tx.storyAuditLog.create({data:{storyId,actorId,action:'MEDIA_UPLOAD_GRANTED'}});
      });
      return {mediaId:reserved.id,kind:input.kind,status:'PENDING',uploadUrl:grant.uploadUrl,expiresAt,revision:input.revision+2};
    }catch(error){
      const diagnostic=error instanceof CloudflareError?error.message:'local persistence or revision failure';
      this.logger.warn('Media provisioning '+input.kind+': '+diagnostic);
      // Do not remove a persisted grant if the database commit outcome is ambiguous.
      try{
        const changed=await this.db.storyMedia.updateMany({where:{id:reserved.id,provider:null,status:'PENDING'},data:{status:'FAILED'}});
        if(changed.count===1&&grant)await client.deleteAsset(input.kind,grant.assetId);
      }catch{this.logger.warn('Media provisioning reconciliation required: '+reserved.id);}
      throw new BadGatewayException({message:'Media provisioning failed; inspect draft before retrying',diagnostic});
    }
  }
}
