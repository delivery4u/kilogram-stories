import { Module } from '@nestjs/common';
import { StoriesDatabase } from './database';
import { HealthController } from './health';
import { StoriesCore } from './stories/core';
import { StoriesFeedController } from './stories/feed.controller';
import { StoriesAdminController } from './stories/admin.controller';
import { GatewayGuard } from './stories/admin-auth';
import { MediaUploadController } from './media/upload.controller';
import { MediaUploadService } from './media/upload';
import { MediaReadinessService } from './media/readiness';
import { MediaReadinessController } from './media/readiness.controller';
@Module({controllers:[HealthController,StoriesFeedController,StoriesAdminController,MediaUploadController,MediaReadinessController],providers:[StoriesDatabase,StoriesCore,GatewayGuard,MediaUploadService,MediaReadinessService]})
export class AppModule {}
