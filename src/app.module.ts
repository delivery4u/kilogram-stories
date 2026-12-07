import { Module } from '@nestjs/common';
import { StoriesDatabase } from './database';
import { HealthController } from './health';
@Module({ controllers: [HealthController], providers: [StoriesDatabase] })
export class AppModule {}
