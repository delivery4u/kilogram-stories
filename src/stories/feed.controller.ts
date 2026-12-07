import { Controller, Get, Query, Header, NotFoundException } from '@nestjs/common';
import { StoriesCore } from './core';
@Controller('api/v1/stories')
export class StoriesFeedController {
  constructor(private readonly core: StoriesCore) {}
  @Get('feed')
  @Header('Cache-Control','no-store')
  feed(@Query('locale') locale: string = 'pl') {
    if (process.env.STORIES_PUBLIC_FEED_ENABLED !== 'true') throw new NotFoundException();
    return this.core.feed(locale);
  }
}
