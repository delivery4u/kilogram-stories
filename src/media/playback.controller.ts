import { performance } from 'node:perf_hooks';
import type { ServerResponse } from 'node:http';
import { Res, BadRequestException, NotFoundException, Body, Controller, Get, Header, Headers, Param, Post, Query, UseGuards } from '@nestjs/common';
import { GatewayGuard } from '../stories/admin-auth';
import { actor, objectBody, revision } from '../stories/admin.controller';
import { MediaPlaybackService, isPlaybackDelivery } from './playback';
import { publicPlaybackAdmission } from '../stories/public-admission';
import { isImageQuality } from './adaptive-images';
function id(value:string){if(!/^[A-Za-z0-9_-]{1,128}$/.test(value))throw new BadRequestException('Invalid identifier');return value;}
@Controller('internal/v1/stories')
@UseGuards(GatewayGuard)
export class MediaPreviewController{
 constructor(private readonly service:MediaPlaybackService){}
 @Get(':id/media/preview')
 @Header('Cache-Control','no-store')
 preview(@Param('id') storyId:string){return this.service.preview(id(storyId));}
 @Post(':id/media/ready')
 @Header('Cache-Control','no-store')
 ready(@Headers('x-stories-actor') a:unknown,@Param('id') storyId:string,@Body() body:unknown){return this.service.confirmReady(actor(a),id(storyId),revision(objectBody(body,['revision']).revision));}
}
@Controller('api/v1/stories')
export class PublicPlaybackController{
 constructor(private readonly service:MediaPlaybackService){}
 @Get(':id/playback')
 @Header('Cache-Control','private, no-store')
 @Header('X-Robots-Tag','noindex, nofollow')
 playback(@Param('id') storyId:string,@Query('quality') quality:unknown='default',@Res({passthrough:true}) response?:ServerResponse,@Query('delivery') delivery:unknown='legacy'){
  if(process.env.STORIES_PUBLIC_FEED_ENABLED!=='true')throw new NotFoundException();
  const validId=id(storyId);
  if(!isImageQuality(quality))throw new BadRequestException('Invalid quality');
  if(!isPlaybackDelivery(delivery))throw new BadRequestException('Invalid delivery');
  const start=performance.now();
  return publicPlaybackAdmission.run(async()=>{
   const result=await this.service.publicPlayback(validId,quality,delivery);
   response?.setHeader('Server-Timing',`playback;dur=${(performance.now()-start).toFixed(1)}`);
   return result;
  });
 }
}
