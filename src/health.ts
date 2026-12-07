import { Controller, Get, Header, ServiceUnavailableException } from '@nestjs/common';
import { StoriesDatabase } from './database';

@Controller('health')
export class HealthController {
  constructor(private readonly db: StoriesDatabase) {}
  @Get('live')
  @Header('Cache-Control', 'no-store')
  live() { return { status: 'ok', service: 'kilogram-stories' }; }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async ready() {
    try {
      // Check migration availability as well as connectivity.
      await this.db.storiesFoundation.findFirst({ select: { id: true } });
      return { status: 'ready' };
    } catch {
      throw new ServiceUnavailableException({ status: 'not_ready' });
    }
  }
}
