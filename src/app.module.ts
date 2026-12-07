import { Module } from '@nestjs/common';
import { StoriesDatabase } from './database';
import { HealthController } from './health';
import { StoriesCore } from './stories/core';
import { StoriesFeedController } from './stories/feed.controller';
@Module({controllers:[HealthController,StoriesFeedController],providers:[StoriesDatabase,StoriesCore]})
export class AppModule {}
