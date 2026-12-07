import { BadRequestException, Body, Controller, Header, Headers, Param, Post, UseGuards } from '@nestjs/common';
import { GatewayGuard } from '../stories/admin-auth';
import { actor, objectBody, revision } from '../stories/admin.controller';
import { MediaReadinessService } from './readiness';
@Controller('internal/v1/stories')
@UseGuards(GatewayGuard)
export class MediaReadinessController{
  constructor(private readonly media:MediaReadinessService){}
  @Post(':id/media/refresh')
  @Header('Cache-Control','no-store')
  refresh(@Headers('x-stories-actor') a:unknown,@Param('id') id:string,@Body() body:unknown){
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw new BadRequestException('Invalid identifier');
    return this.media.refresh(actor(a),id,revision(objectBody(body,['revision']).revision));
  }
}
