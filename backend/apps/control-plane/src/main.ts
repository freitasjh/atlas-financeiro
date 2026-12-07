import 'reflect-metadata';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { corsOptions } from './config/cors';
import { validateEnv } from './config/env.schema';

async function bootstrap() {
  validateEnv(process.env);
  const app = await NestFactory.create(AppModule);
  // Allowlist explícita: dev = origens locais do Vite; produção = env. Nunca
  // origin irrestrito com credentials.
  app.enableCors(corsOptions());
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.listen(Number(process.env.PORT ?? 3002));
}

void bootstrap();
