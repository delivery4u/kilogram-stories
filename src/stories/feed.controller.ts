import { performance } from 'node:perf_hooks';
import type { ServerResponse } from 'node:http';
import { Res, BadRequestException, Controller, Get, Query, Header, NotFoundException } from '@nestjs/common';
import { StoriesCore } from './core';
import { publicFeedAdmission } from './public-admission';
@Controller('api/v1/stories')
export class StoriesFeedController {
  constructor(private readonly core: StoriesCore) {}
  private readonly pending = new Map<string, ReturnType<StoriesCore['feed']>>();
  private read(locale:string){
    if(process.env.STORIES_FEED_SINGLE_FLIGHT_ENABLED!=='true')return this.core.feed(locale);
    const key=locale+':'+(process.env.STORIES_LISTING_TARGETS_ENABLED==='true')+':'+(process.env.STORIES_ARTICLE_TARGETS_ENABLED==='true');
    const existing=this.pending.get(key);
    if(existing)return existing;
    const task=this.core.feed(locale).finally(()=>{if(this.pending.get(key)===task)this.pending.delete(key);});
    this.pending.set(key,task);
    return task;
  }
  @Get('feed')
  @Header('Cache-Control','private, no-store')
  @Header('X-Robots-Tag','noindex, nofollow')
  feed(@Query('locale') locale: string = 'pl', @Res({passthrough:true}) response?:ServerResponse) {
    if (process.env.STORIES_PUBLIC_FEED_ENABLED !== 'true') throw new NotFoundException();
    if (!['pl','en','ar','ru','all'].includes(locale)) throw new BadRequestException('Invalid locale');
    const start=performance.now();
    return publicFeedAdmission.run(async()=>{
      const result=await this.read(locale);
      response?.setHeader('Server-Timing',`feed;dur=${(performance.now()-start).toFixed(1)}`);
      return result;
    });
  }
}
