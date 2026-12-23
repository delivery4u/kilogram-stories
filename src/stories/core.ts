import { Injectable, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { StoriesDatabase } from '../database';
import { isLocale, locales, publicationWindow } from './lifecycle';
import { StoryTargetKind, Prisma } from '@prisma/client';
import { publicMediaMetadata } from '../media/dimensions';
import { activeStoryWhere, assertDraftBinding, isVerifiedTarget, enabledTargetSources, publicationTargetWhere, publicCtaDescriptor, VerifiedTarget } from './listing-target';

@Injectable()
export class StoriesCore {
  constructor(private readonly db: StoriesDatabase) {}
  // Internal service methods only. No HTTP mutation routes until gateway authorization is implemented.
  async createDraft(actorId: string, input: {channelId: string; locale: string; title?: string; targetKind?: StoryTargetKind; targetId?: string; verifiedTarget?: VerifiedTarget}) {
    if (!actorId || !isLocale(input.locale) || !input.channelId || (input.title !== undefined && (typeof input.title !== 'string' || input.title.length > 200)) || Boolean(input.targetKind) !== Boolean(input.targetId) || (input.targetKind && !Object.values(StoryTargetKind).includes(input.targetKind)) || (input.targetId !== undefined && (typeof input.targetId !== 'string' || input.targetId.length > 128))) throw new BadRequestException('Invalid draft');
    assertDraftBinding(input);
    return this.db.$transaction(async tx => {
      const channel = await tx.storyChannel.findUnique({where:{id:input.channelId}});
      if (!channel?.enabled) throw new NotFoundException('Channel unavailable');
      return tx.story.create({data:{channelId:channel.id,locale:input.locale,title:input.title,targetKind:input.targetKind,targetId:input.targetId,createdBy:actorId,audit:{create:{actorId,action:'CREATE_DRAFT'}}}});
    });
  }
  async publish(actorId: string, id: string, revision: number, publishAt?: Date, hours = 24, verifiedTarget?: VerifiedTarget) {
    if (!actorId || !Number.isSafeInteger(revision) || revision < 0) throw new BadRequestException('Invalid command');
    const targetWhere=publicationTargetWhere(verifiedTarget);
    let window;
    try { window = publicationWindow(new Date(), publishAt, hours); } catch { throw new BadRequestException('Invalid publication window'); }
    return this.db.$transaction(async tx => {
      const changed = await tx.story.updateMany({where:{id,revision,status:'DRAFT',...targetWhere,channel:{enabled:true},media:{is:{status:'READY',verifiedAt:{not:null},providerAssetId:{not:null},playbackUrl:{not:null}}}},data:{status:'PUBLISHED',...window,revision:{increment:1}}});
      if (changed.count !== 1) throw new ConflictException('Story not publishable or revision changed');
      await tx.storyAuditLog.create({data:{storyId:id,actorId,action:'PUBLISH'}});
      return tx.story.findUniqueOrThrow({where:{id}});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
  }
  async withdraw(actorId: string, id: string, revision: number) {
    return this.transition(actorId,id,revision,'PUBLISHED','WITHDRAWN');
  }
  async archive(actorId: string, id: string, revision: number) {
    return this.transition(actorId,id,revision,['DRAFT','WITHDRAWN'],'ARCHIVED');
  }
  private async transition(actorId:string,id:string,revision:number,from:'PUBLISHED'|('DRAFT'|'WITHDRAWN')[],to:'WITHDRAWN'|'ARCHIVED') {
    if (!actorId || !Number.isSafeInteger(revision) || revision < 0) throw new BadRequestException('Invalid command');
    return this.db.$transaction(async tx=>{
      const changed=await tx.story.updateMany({where:{id,revision,status:Array.isArray(from)?{in:from}:from},data:{status:to,revision:{increment:1}}});
      if(changed.count!==1) throw new ConflictException('Invalid transition or revision changed');
      await tx.storyAuditLog.create({data:{storyId:id,actorId,action:to}});
      return tx.story.findUniqueOrThrow({where:{id}});
    });
  }
  async draftTarget(id:string){
    const row=await this.db.story.findFirst({where:{id,status:'DRAFT'},select:{revision:true,targetKind:true,targetId:true}});
    if(!row)throw new NotFoundException();
    return row;
  }
  async ctaCandidate(id:string,now=new Date()){
    const sources=enabledTargetSources();
    if(process.env.STORIES_PUBLIC_FEED_ENABLED!=='true'||!sources.length)throw new NotFoundException();
    const row=await this.db.story.findFirst({where:{id,...activeStoryWhere(now),targetKind:{in:sources},targetId:{not:null}},select:{targetKind:true,targetId:true}});
    if(!row||!sources.some(source=>source===row.targetKind)||!isVerifiedTarget(row.targetKind,row.targetId))throw new NotFoundException();
    // Internal candidate only, never a public navigation result. Main API must revalidate.
    return {version:1 as const,source:row.targetKind,id:row.targetId};
  }
  async feed(locale: string, now = new Date()) {
    if (locale !== 'all' && !isLocale(locale)) throw new BadRequestException('Invalid locale');
    // All is an explicit public feed scope, never a stored publication language.
    const language = locale === 'all' ? {in:[...locales]} : locale;
    const rows = await this.db.story.findMany({where:{locale:language,...activeStoryWhere(now)},orderBy:[{channel:{position:'asc'}},{publishAt:'desc'},{id:'asc'}],take:100,select:{id:true,title:true,locale:true,publishAt:true,expiresAt:true,targetKind:true,targetId:true,channel:{select:{key:true,kind:true}},media:{select:{kind:true,playbackUrl:true,width:true,height:true,durationSeconds:true}}}});
    return {items:rows.map(({targetKind,targetId,...row})=>({...row,media:row.media?{kind:row.media.kind,playbackUrl:row.media.playbackUrl,...publicMediaMetadata(row.media)}:row.media,...(enabledTargetSources().some(source=>source===targetKind)?publicCtaDescriptor({...row,targetKind,targetId}):{})}))};
  }
}
