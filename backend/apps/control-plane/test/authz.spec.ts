import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { controlPlaneCheckResponse } from '@shared/v1';
import { AppModule } from '../src/app.module';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { configureEnv, createTestApp, signToken, unsignedToken, type TestEnv } from './support/setup';

describe('autorização no app control-plane', () => {
  let app: INestApplication;
  let env: TestEnv;

  beforeAll(async () => {
    env = configureEnv();
    const sessions = createInMemorySessionStore();
    sessions.enrollMfa('u-1');
    app = await createTestApp(
      AppModule,
      CONTROL_PLANE_DB,
      {
        token: CONTROL_PLANE_DB,
        schema: 'control_plane',
        role: 'control_plane_app_role',
        probe: vi.fn(async () => true),
      },
      [{ token: SESSION_STORE, value: sessions }],
    );
  });

  afterAll(async () => {
    await app?.close();
  });

  it('whenNoToken_thenReturns401', async () => {
    await request(app.getHttpServer()).get('/auth/check').expect(401);
  });

  it('whenTokenFromClienteContext_thenReturns401', async () => {
    const token = signToken(env, { sub: 'u-1', role: 'super_admin' }, {
      issuer: 'https://issuer.test/cliente',
      audience: 'atlas-cliente',
    });
    await request(app.getHttpServer())
      .get('/auth/check')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('whenExpiredToken_thenReturns401', async () => {
    const token = signToken(env, { sub: 'u-1', role: 'super_admin' }, { expiresIn: '-1s' });
    await request(app.getHttpServer())
      .get('/auth/check')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);
  });

  it('whenUnsignedToken_thenReturns401', async () => {
    await request(app.getHttpServer())
      .get('/auth/check')
      .set('Authorization', `Bearer ${unsignedToken({ sub: 'u-1', role: 'super_admin' })}`)
      .expect(401);
  });

  it('whenRoleNotAllowed_thenReturns403', async () => {
    const token = signToken(env, { sub: 'u-2', role: 'viewer' });
    await request(app.getHttpServer())
      .get('/auth/check')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('whenRoleAllowed_thenReturns200WithoutPii', async () => {
    const token = signToken(env, { sub: 'u-1', role: 'super_admin', mfa: true });
    const response = await request(app.getHttpServer())
      .get('/auth/check')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      controlPlaneCheckResponse.safeParse({
        authorized: response.body.authorized,
        context: response.body.context,
        role: response.body.role,
      }).success,
    ).toBe(true);
    expect(response.body).toEqual({
      authorized: true,
      context: 'control-plane',
      role: 'super_admin',
    });
  });

  it('whenSuperAdminWithoutMfa_thenReturns403', async () => {
    const token = signToken(env, { sub: 'u-1', role: 'super_admin' });
    await request(app.getHttpServer())
      .get('/auth/check')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('whenExtraFieldInValidatedBody_thenReturns400NamingTheField', async () => {
    const response = await request(app.getHttpServer())
      .post('/contracts/validate')
      .send({
        version: 'v1',
        data: { status: 'ok', db: 'up', context: 'control-plane' },
        injectedField: 'x',
      })
      .expect(400);
    expect(JSON.stringify(response.body)).toContain('injectedField');
    expect(JSON.stringify(response.body)).not.toContain(['contexto', 'inválido'].join(' '));
  });
});
