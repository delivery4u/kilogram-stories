import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { readConfig } from './config';
import { readMediaConfig } from './media/config';

async function bootstrap() {
  const { port } = readConfig(process.env);
  readMediaConfig(process.env);
  if(process.env.STORIES_ADMIN_GATEWAY_ENABLED==='true' && !/^[a-f0-9]{64}$/.test(process.env.STORIES_GATEWAY_TOKEN??'')) throw new Error('Invalid gateway configuration');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.set('query parser','simple');
  app.useBodyParser('json',{limit:'16kb',inflate:false});
  app.enableShutdownHooks();
  await app.listen(port, '0.0.0.0');
}
bootstrap().catch(() => { console.error('Stories startup failed; check configuration'); process.exitCode = 1; });
