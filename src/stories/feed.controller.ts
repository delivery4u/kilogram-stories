import { BadRequestException, Controller, Get, Query, Header, NotFoundException } from '@nestjs/common';
import { StoriesCore } from './core';
import { publicFeedAdmission } from './public-admission';
@Controller('api/v1/stories')
export class StoriesFeedController {
  constructor(private readonly core: StoriesCore) {}
  @Get('feed')
  @Header('Cache-Control','private, no-store')
  @Header('X-Robots-Tag','noindex, nofollow')
  feed(@Query('locale') locale: string = 'pl') {
    if (process.env.STORIES_PUBLIC_FEED_ENABLED !== 'true') throw new NotFoundException();
    if (!['pl','en','ar','ru','all'].includes(locale)) throw new BadRequestException('Invalid locale');
    return publicFeedAdmission.run(()=>this.core.feed(locale));
  }
}
