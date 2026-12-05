import 'reflect-metadata';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { validateEnv } from './config/env.schema';

async function bootstrap() {
  validateEnv(process.env);
  const app = await NestFactory.create(AppModule);
  // Dev: Vite pode subir em qualquer porta se 5173 estiver ocupada.
  // Produção: allowlist explícita (ajustar quando o domínio real for definido).
  app.enableCors({
    origin:
      process.env.NODE_ENV === 'production'
        ? ['http://localhost:5173', 'http://127.0.0.1:5173']
        : true,
    credentials: false,
  });
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.listen(Number(process.env.PORT ?? 3001));
}

void bootstrap();
