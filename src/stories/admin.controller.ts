import { BadRequestException, Body, Controller, Get, Header, Headers, Param, Post, UseGuards } from '@nestjs/common';
import { StoriesCore } from './core';
import { StoriesDatabase } from '../database';
import { GatewayGuard } from './admin-auth';
import { effectiveStatus, isLocale } from './lifecycle';
import { StoryTargetKind } from '@prisma/client';
import { parseVerifiedTarget } from './listing-target';

export function actor(value:unknown):string {
  if(typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new BadRequestException('Invalid actor');
  return value;
}
export function objectBody(value:unknown, allowed:string[]):Record<string,unknown> {
  if(!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k=>!allowed.includes(k))) throw new BadRequestException('Invalid command body');
  return value as Record<string,unknown>;
}
function identifier(value:unknown):string {
  if(typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new BadRequestException('Invalid identifier');
  return value;
}
export function revision(value:unknown):number {
  if(typeof value !== 'number' || !Number.isSafeInteger(value) || value<0 || value>=2147483647) throw new BadRequestException('Invalid revision');
  return value;
}
export function draftInput(value:unknown) {
  const b=objectBody(value,['channelId','locale','title','targetKind','targetId','verifiedTarget']);
  const channelId=identifier(b.channelId);
  if(!isLocale(b.locale)) throw new BadRequestException('Invalid locale');
  if(b.title!==undefined && (typeof b.title!=='string' || b.title.length>200)) throw new BadRequestException('Invalid title');
  if((b.targetKind===undefined)!==(b.targetId===undefined)) throw new BadRequestException('Invalid target');
  if(b.targetKind!==undefined && (typeof b.targetKind!=='string'||!Object.values(StoryTargetKind).includes(b.targetKind as StoryTargetKind))) throw new BadRequestException('Invalid target');
  return {channelId,locale:b.locale,title:b.title as string|undefined,targetKind:b.targetKind as StoryTargetKind|undefined,targetId:b.targetId===undefined?undefined:identifier(b.targetId),verifiedTarget:parseVerifiedTarget(b.verifiedTarget)};
}
export function publishInput(value:unknown) {
  const b=objectBody(value,['revision','publishAt','hours','verifiedTarget']);
  let publishAt:Date|undefined;
  if(b.publishAt!==undefined){
    if(typeof b.publishAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(b.publishAt)) throw new BadRequestException('Invalid publishAt');
    publishAt=new Date(b.publishAt);
    if(!Number.isFinite(publishAt.getTime()) || publishAt.toISOString()!==b.publishAt.replace(/Z$/,b.publishAt.includes('.')?'Z':'.000Z')) throw new BadRequestException('Invalid publishAt');
  }
  const hours=b.hours===undefined?24:b.hours;
  if(typeof hours!=='number'||!Number.isInteger(hours)||hours<1||hours>168) throw new BadRequestException('Invalid hours');
  return {revision:revision(b.revision),publishAt,hours,verifiedTarget:parseVerifiedTarget(b.verifiedTarget)};
}
@Controller('internal/v1/stories')
@UseGuards(GatewayGuard)
export class StoriesAdminController {
  constructor(private readonly core:StoriesCore,private readonly db:StoriesDatabase){}
  @Get('channels')
  @Header('Cache-Control','no-store')
  channels(){return this.db.storyChannel.findMany({orderBy:[{position:'asc'},{id:'asc'}],take:100});}
  @Get()
  @Header('Cache-Control','no-store')
  async list(){
    const now=new Date();
    const rows=await this.db.story.findMany({take:100,orderBy:[{createdAt:'desc'},{id:'desc'}],include:{media:true,channel:true}});
    return {items:rows.map(row=>({...row,effectiveStatus:effectiveStatus(row,now)}))};
  }
  @Get(':id/target')
  @Header('Cache-Control','no-store')
  draftTarget(@Headers('x-stories-actor') a:unknown,@Param('id') id:string){actor(a);return this.core.draftTarget(identifier(id));}
  @Get(':id/cta-candidate')
  @Header('Cache-Control','no-store')
  ctaCandidate(@Headers('x-stories-actor') a:unknown,@Param('id') id:string){actor(a);return this.core.ctaCandidate(identifier(id));}
  @Post('draft')
  @Header('Cache-Control','no-store')
  draft(@Headers('x-stories-actor') a:unknown,@Body() b:unknown){return this.core.createDraft(actor(a),draftInput(b));}
  @Post(':id/publish')
  @Header('Cache-Control','no-store')
  publish(@Headers('x-stories-actor') a:unknown,@Param('id') id:string,@Body() b:unknown){
    const p=publishInput(b);return this.core.publish(actor(a),identifier(id),p.revision,p.publishAt,p.hours,p.verifiedTarget);
  }
  @Post(':id/withdraw')
  @Header('Cache-Control','no-store')
  withdraw(@Headers('x-stories-actor') a:unknown,@Param('id') id:string,@Body() b:unknown){return this.core.withdraw(actor(a),identifier(id),revision(objectBody(b,['revision']).revision));}
  @Post(':id/archive')
  @Header('Cache-Control','no-store')
  archive(@Headers('x-stories-actor') a:unknown,@Param('id') id:string,@Body() b:unknown){return this.core.archive(actor(a),identifier(id),revision(objectBody(b,['revision']).revision));}
}
