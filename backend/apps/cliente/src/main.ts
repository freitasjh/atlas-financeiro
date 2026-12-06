import 'reflect-metadata';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { validateEnv } from './config/env.schema';
import { installOfxBodyLimit } from './ofx/ofx-payload-limit';

async function bootstrap() {
  validateEnv(process.env);
  // G1 (ofx-import-nest): limite do parser alinhado a 2MB, com envelope v1
  // nomeado acima dele — nunca o 413 cru do parser padrão.
  const adapter = new ExpressAdapter();
  const app = await NestFactory.create(AppModule, adapter, { bodyParser: false });
  // Dev: Vite pode subir em qualquer porta se 5173 estiver ocupada.
  // Produção: allowlist explícita (ajustar quando o domínio real for definido).
  // CORS ANTES do parser/limite: o 413 convertido em 400 também leva ACAO.
  app.enableCors({
    origin:
      process.env.NODE_ENV === 'production'
        ? ['http://localhost:5173', 'http://127.0.0.1:5173']
        : true,
    credentials: false,
  });
  installOfxBodyLimit(adapter);
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.listen(Number(process.env.PORT ?? 3001));
}

void bootstrap();
