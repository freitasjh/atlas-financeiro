import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import {
  categoryEnvelope,
  categoryListEnvelope,
  fieldErrorEnvelopeSchema,
} from '@shared/v1';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CLIENTE_DB } from '../src/database/database.tokens';
import { loadB2Env } from './support/b2-gate';
import { applyClienteMigration } from './support/migrate';
import { applyCategoriesUsageSchema } from './support/categories-schema';
import { namedDbFor } from './support/c2-role';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * RF-03 — a borda `categories` fala o contrato v1 congelado (SPEC §5.4):
 * 201/200 com envelope estrito e 400 com `fieldErrorEnvelopeSchema` + JSON.
 */
const USER_A = randomUUID();
const CATEGORY = randomUUID();

describe('categories contrato HTTP — RF-03', () => {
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
    await applyCategoriesUsageSchema(pool);
    await pool.query('DELETE FROM cliente.categories WHERE user_id = $1', [USER_A]);
    await pool.query(
      `INSERT INTO cliente.categories (id, user_id, name, type, color_hex)
       VALUES ($1, $2, 'Contrato', 'income', NULL)`,
      [CATEGORY, USER_A],
    );
    app = await createTestApp(AppModule, CLIENTE_DB, namedDbFor(pool), [
      { token: SESSION_STORE, value: createInMemorySessionStore() },
    ]);
    token = signToken(env, { sub: USER_A, role: 'admin' });
  });

  afterAll(async () => {
    await app?.close();
    if (pool) {
      await pool.query('DELETE FROM cliente.categories WHERE user_id = $1', [USER_A]);
      await pool.end();
    }
  });

  it('whenListing_thenBodyParsesCategoryListEnvelope', async () => {
    const response = await request(app.getHttpServer())
      .get('/categories')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.headers['content-type']).toMatch(/application\/json/);
    const parsed = categoryListEnvelope.parse(response.body);
    expect(parsed.data.map((item) => item.id)).toEqual([CATEGORY]);
  });

  it('whenCreating_thenBodyParsesCategoryEnvelope', async () => {
    const response = await request(app.getHttpServer())
      .post('/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Via contrato', type: 'expense', color: null })
      .expect(201);

    const parsed = categoryEnvelope.parse(response.body);
    expect(parsed.data).toMatchObject({
      name: 'Via contrato',
      type: 'expense',
      color: null,
      usageCount: 0,
    });
    await pool.query('DELETE FROM cliente.categories WHERE id = $1', [parsed.data.id]);
  });

  it('whenPatching_thenBodyParsesCategoryEnvelope', async () => {
    const response = await request(app.getHttpServer())
      .patch(`/categories/${CATEGORY}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Contrato renomeado' })
      .expect(200);

    expect(categoryEnvelope.parse(response.body).data.name).toBe('Contrato renomeado');
  });

  it('whenExtraField_then400ParsesFieldErrorEnvelopeAndNamesField', async () => {
    const response = await request(app.getHttpServer())
      .post('/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'X', type: 'expense', user_id: USER_A })
      .expect(400);

    expect(response.headers['content-type']).toMatch(/application\/json/);
    const parsed = fieldErrorEnvelopeSchema.parse(response.body);
    expect(parsed.field).toBe('user_id');
  });

  it('whenMultipleExtraFields_then400NamesFirstUnrecognizedField', async () => {
    // Zod v4 agrupa 2+ extras em `Unrecognized keys: "user_id", "tenant_id"`;
    // o filtro precisa nomear o primeiro campo, não cair em `body`.
    const response = await request(app.getHttpServer())
      .post('/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'X', type: 'expense', user_id: USER_A, tenant_id: randomUUID() })
      .expect(400);

    const parsed = fieldErrorEnvelopeSchema.parse(response.body);
    expect(parsed.field).toBe('user_id');
    expect(parsed.message).toContain('tenant_id');
  });

  it('whenUsageRequested_thenEnvelopeIsVersioned', async () => {
    const response = await request(app.getHttpServer())
      .get(`/categories/${CATEGORY}/usage`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(response.body).toEqual({ version: 'v1', data: { usageCount: 0 } });
  });

  it('whenDdlAndServiceScanned_thenNoParentIdOrIsSystemColumn', () => {
    const root = process.cwd();
    const sourceDir = path.join(root, 'apps/cliente/src/categories');
    const files = [
      path.join(root, 'migrations/002_cliente_categories.sql'),
      ...readdirSync(sourceDir)
        .filter((name) => name.endsWith('.ts'))
        .map((name) => path.join(sourceDir, name)),
    ];
    const stripped = files.map((file) =>
      readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|[^:])\/\/.*$/gm, '$1 ')
        .replace(/(^|\s)--.*$/gm, '$1 '),
    );
    for (const term of ['parent_id', 'is_system', 'icon_code', 'spending_limit_cents', 'updated_at']) {
      expect(stripped.join('\n'), `${term} fora do contrato/DDL/serviço`).not.toContain(term);
    }
  });
});
