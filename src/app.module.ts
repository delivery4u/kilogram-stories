import { Module } from '@nestjs/common';
import { StoriesDatabase } from './database';
import { HealthController } from './health';
import { StoriesCore } from './stories/core';
import { StoriesFeedController } from './stories/feed.controller';
import { StoriesAdminController } from './stories/admin.controller';
import { GatewayGuard } from './stories/admin-auth';
@Module({controllers:[HealthController,StoriesFeedController,StoriesAdminController],providers:[StoriesDatabase,StoriesCore,GatewayGuard]})
export class AppModule {}
