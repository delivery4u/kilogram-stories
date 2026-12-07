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
import { MediaPlaybackService } from './media/playback';
import { MediaPreviewController, PublicPlaybackController } from './media/playback.controller';
@Module({controllers:[HealthController,StoriesFeedController,StoriesAdminController,MediaUploadController,MediaReadinessController,MediaPreviewController,PublicPlaybackController],providers:[StoriesDatabase,StoriesCore,GatewayGuard,MediaUploadService,MediaReadinessService,MediaPlaybackService]})
export class AppModule {}
