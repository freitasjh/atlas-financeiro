import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import { fieldErrorEnvelopeSchema, kpiEnvelope } from '@shared/v1';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { namedDbFor } from './support/c2-role';
import { applyClienteMigration } from './support/migrate';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * RF-01/RF-09 — rota única `GET /dashboard/kpis` sob `AuthGuard`. Sem parâmetro
 * de dono: `strictObject` vazio nomeia campo extra em 400; dono não-UUID é
 * 404 fixo; nenhum corpo devolve `sub`, token ou valor alheio.
 */
const USER = randomUUID();

describe('RF-01 — GET /dashboard/kpis com AuthGuard e erros sem PII', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let token: string;

  beforeAll(async () => {
    env = configureEnv();
    const b2 = loadB2Env();
    expect(b2.CLIENTE_DATABASE_URL, 'CLIENTE_DATABASE_URL ausente (B2)').toBeTruthy();
    pool = new Pool({ connectionString: b2.CLIENTE_DATABASE_URL });
    await applyClienteMigration(pool);
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    token = signToken(env, { sub: USER, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  function get(query = '') {
    return request(app.getHttpServer())
      .get(`/dashboard/kpis${query}`)
      .set('Authorization', `Bearer ${token}`);
  }

  it('whenAuthenticatedRequestArrives_then200EnvelopeHasNoOwnerField', async () => {
    const response = await get().expect(200);
    const parsed = kpiEnvelope.parse(response.body);
    expect(parsed.version).toBe('v1');
    expect(Object.keys(parsed.data)).not.toContain('user_id');
    expect(JSON.stringify(parsed)).not.toContain(USER);
    expect(parsed.data.hasAnyData).toBe(false);
    expect(parsed.data.monthlySeries).toHaveLength(12);
  });

  it('whenTokenIsMissing_then401WithoutRawBody', async () => {
    const response = await request(app.getHttpServer()).get('/dashboard/kpis').expect(401);
    expect(JSON.stringify(response.body)).not.toContain(USER);
  });

  it('whenSubIsNotUuid_then404IsFixedWithoutEcho', async () => {
    const legacy = 'usuario-sem-uuid';
    const response = await request(app.getHttpServer())
      .get('/dashboard/kpis')
      .set('Authorization', `Bearer ${signToken(env, { sub: legacy, role: 'admin' })}`)
      .expect(404);
    const body = JSON.stringify(response.body);
    expect(body).toContain('dashboard-kpis-unavailable');
    expect(body).not.toContain(legacy);
    expect(response.body).not.toHaveProperty('statusCode', 403);
  });

  it('whenUnknownQueryIsSent_then400NamesTheField', async () => {
    const response = await get('?user_id=' + randomUUID()).expect(400);
    expect(fieldErrorEnvelopeSchema.parse(response.body)).toMatchObject({
      version: 'v1',
      field: 'user_id',
    });
  });
});
