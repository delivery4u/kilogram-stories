import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { readConfig } from './config';

async function bootstrap() {
  const { port } = readConfig(process.env);
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.enableShutdownHooks();
  await app.listen(port, '0.0.0.0');
}
bootstrap().catch(() => { console.error('Stories startup failed; check configuration'); process.exitCode = 1; });
