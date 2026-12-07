import { Controller, Get, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { DEV_CORS_ORIGINS, corsOptions, corsOrigins } from '../src/config/cors';

@Controller('ping')
class PingController {
  @Get()
  ping(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [PingController] })
class PingModule {}

const DEV_ENV = { NODE_ENV: 'development' } as NodeJS.ProcessEnv;
const PROD_ENV = {
  NODE_ENV: 'production',
  CONTROL_PLANE_CORS_ORIGINS: 'https://admin.atlas.example, https://ops.atlas.example',
} as NodeJS.ProcessEnv;

async function appWith(env: NodeJS.ProcessEnv): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [PingModule] }).compile();
  const app = moduleRef.createNestApplication();
  app.enableCors(corsOptions(env));
  await app.init();
  return app;
}

const open: INestApplication[] = [];

afterEach(async () => {
  await Promise.all(open.splice(0).map((app) => app.close()));
});

async function start(env: NodeJS.ProcessEnv): Promise<INestApplication> {
  const app = await appWith(env);
  open.push(app);
  return app;
}

describe('CORS do control-plane para o frontend internal (dev e produção)', () => {
  it('whenOriginIsDevVite_thenExactAcaoWithCredentials', async () => {
    const app = await start(DEV_ENV);
    for (const origin of DEV_CORS_ORIGINS) {
      const response = await request(app.getHttpServer()).get('/ping').set('Origin', origin);
      expect(response.headers['access-control-allow-origin']).toBe(origin);
      expect(response.headers['access-control-allow-origin']).not.toBe('*');
      expect(response.headers['access-control-allow-credentials']).toBe('true');
    }
  });

  it('whenOriginIsNotListed_thenNoAcaoHeader', async () => {
    const app = await start(DEV_ENV);
    const response = await request(app.getHttpServer())
      .get('/ping')
      .set('Origin', 'http://evil.example');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('whenPreflightFromDevOrigin_thenAllowed', async () => {
    const app = await start(DEV_ENV);
    const response = await request(app.getHttpServer())
      .options('/ping')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET');
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(response.headers['access-control-allow-methods']).toBeTruthy();
  });

  it('whenProduction_thenOnlyEnvAllowlist', async () => {
    const app = await start(PROD_ENV);
    const allowed = await request(app.getHttpServer())
      .get('/ping')
      .set('Origin', 'https://admin.atlas.example');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://admin.atlas.example');
    const dev = await request(app.getHttpServer())
      .get('/ping')
      .set('Origin', 'http://localhost:5173');
    expect(dev.headers['access-control-allow-origin']).toBeUndefined();
    const unknown = await request(app.getHttpServer())
      .get('/ping')
      .set('Origin', 'https://evil.example');
    expect(unknown.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('whenProductionWithoutEnv_thenNoOriginAllowed', async () => {
    const app = await start({ NODE_ENV: 'production' } as NodeJS.ProcessEnv);
    const response = await request(app.getHttpServer())
      .get('/ping')
      .set('Origin', 'http://localhost:5173');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('whenOriginsComputed_thenNeverWildcard', () => {
    for (const env of [DEV_ENV, PROD_ENV, { NODE_ENV: 'production' } as NodeJS.ProcessEnv]) {
      expect(corsOrigins(env)).not.toContain('*');
    }
    expect(corsOrigins(DEV_ENV)).toEqual([...DEV_CORS_ORIGINS]);
    expect(corsOrigins(PROD_ENV)).toEqual([
      'https://admin.atlas.example',
      'https://ops.atlas.example',
    ]);
    expect(corsOrigins({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toEqual([]);
  });
});
