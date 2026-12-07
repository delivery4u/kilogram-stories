import { BadRequestException, Body, Controller, Header, Headers, Param, Post, UseGuards } from '@nestjs/common';
import { GatewayGuard } from '../stories/admin-auth';
import { actor } from '../stories/admin.controller';
import { MediaUploadService } from './upload';
@Controller('internal/v1/stories')
@UseGuards(GatewayGuard)
export class MediaUploadController{
  constructor(private readonly media:MediaUploadService){}
  @Post(':id/media/upload')
  @Header('Cache-Control','no-store')
  create(@Headers('x-stories-actor') a:unknown,@Param('id') id:string,@Body() body:unknown){
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw new BadRequestException('Invalid identifier');
    return this.media.create(actor(a),id,body);
  }
}
