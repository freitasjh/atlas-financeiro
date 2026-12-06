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
  // Dev: Vite pode subir em qualquer porta localhost se 5173 estiver ocupada.
  // Produção: allowlist explícita (domínio real pendente de decisão humana).
  // Nunca origin irrestrito — o cookie HttpOnly de `pendingAuthIntent` exige
  // credentials:true com origem nomeada. CORS ANTES do parser/limite: o 413
  // convertido em 400 também leva ACAO.
  const productionOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];
  app.enableCors({
    origin:
      process.env.NODE_ENV === 'production'
        ? productionOrigins
        : [/^http:\/\/localhost:\d+$/, ...productionOrigins],
    credentials: true,
  });
  installOfxBodyLimit(adapter);
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.listen(Number(process.env.PORT ?? 3001));
}

void bootstrap();
