import { randomBytes, randomUUID } from 'node:crypto';
import { hashPassword } from '@security/password-hasher';
import request from 'supertest';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import {
  authFlowErrorEnvelope,
  loginResponse,
  operatorSessionEnvelope,
} from '@shared/v1';
import { AppModule } from '../src/app.module';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { base32Decode, hotp, stepAt } from '../src/operator-auth/domain/totp';
import { loadControlPlaneDatabaseUrl } from './support/env';
import { applyControlPlaneMigration } from './support/migrate';
import { configureEnv, createTestApp } from './support/setup';

const CONTROL_PLANE_URL = loadControlPlaneDatabaseUrl();

describe.skipIf(!CONTROL_PLANE_URL)('HTTP real do operador (login → MFA → refresh → logout)', () => {
  let app: INestApplication;
  let pool: Pool;
  const sub = randomUUID();
  const email = `http-${randomUUID().slice(0, 8)}@atlas.test`;
  const password = ['senha', 'do', 'operador', '15'].join('-');
  let totpSecret = '';

  beforeAll(async () => {
    configureEnv();
    process.env.CONTROL_PLANE_DATABASE_URL = CONTROL_PLANE_URL as string;
    process.env.CONTROL_PLANE_MFA_KEYS = JSON.stringify({ k1: randomBytes(32).toString('base64') });
    process.env.CONTROL_PLANE_MFA_ACTIVE_KEY_ID = 'k1';
    process.env.CONTROL_PLANE_REFRESH_TTL_SECONDS = '3600';
    process.env.CONTROL_PLANE_MFA_CHALLENGE_TTL_SECONDS = '300';

    pool = new Pool({ connectionString: CONTROL_PLANE_URL });
    await applyControlPlaneMigration(pool);
    await pool.query(
      `INSERT INTO control_plane.operators (sub, email, password_hash, role)
       VALUES ($1, $2, $3, 'super_admin') ON CONFLICT (sub) DO NOTHING`,
      [sub, email, await hashPassword(password)],
    );

    app = await createTestApp(AppModule, CONTROL_PLANE_DB, {
      token: CONTROL_PLANE_DB,
      schema: 'control_plane',
      role: 'control_plane_app_role',
      url: CONTROL_PLANE_URL,
      pool,
      probe: async () => true,
    });
  });

  afterAll(async () => {
    await app?.close();
    if (!pool) return;
    await pool.query('DELETE FROM control_plane.operator_mfa_challenges WHERE sub = $1', [sub]);
    await pool.query('DELETE FROM control_plane.operator_mfa_secrets WHERE sub = $1', [sub]);
    await pool.query('DELETE FROM control_plane.operator_revocations WHERE sub = $1', [sub]);
    await pool.query('DELETE FROM control_plane.operator_refresh_tokens WHERE sub = $1', [sub]);
    await pool.query('DELETE FROM control_plane.operator_refresh_families WHERE sub = $1', [sub]);
    await pool.query('DELETE FROM control_plane.operators WHERE sub = $1', [sub]);
    await pool.end();
  });

  it('whenFullOperatorFlow_thenContractRoutesAndDbAuthority', async () => {
    const server = app.getHttpServer();

    // credencial inválida: envelope v1 uniforme, sem PII
    const denied = await request(server)
      .post('/auth/login')
      .send({ email, password: 'errada' })
      .expect(401);
    expect(authFlowErrorEnvelope.safeParse(denied.body).success).toBe(true);
    expect(denied.body.error).toBe('operator-invalid-credentials');

    // campo de dono no request: 400 nomeando
    const extra = await request(server)
      .post('/auth/login')
      .send({ email, password, user_id: 'x' })
      .expect(400);
    expect(JSON.stringify(extra.body)).toContain('user_id');

    // login
    const login = await request(server)
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    expect(loginResponse.safeParse(login.body).success).toBe(true);
    const access = login.body.data.accessToken as string;
    const refresh = login.body.data.refreshToken as string;

    // sessão em aal1, sem PII
    const session = await request(server)
      .get('/auth/session')
      .set('Authorization', `Bearer ${access}`)
      .expect(200);
    expect(operatorSessionEnvelope.safeParse(session.body).success).toBe(true);
    expect(session.body.data).toMatchObject({ id: sub, role: 'super_admin', mfa: false, aal: 'aal1' });
    expect(JSON.stringify(session.body)).not.toMatch(/@|email|name/);

    // MFA enroll → challenge → verify
    const enroll = await request(server)
      .post('/auth/mfa/enroll')
      .set('Authorization', `Bearer ${access}`)
      .expect(200);
    const factorId = enroll.body.data.factorId as string;
    const secret = enroll.body.data.secret as string;
    totpSecret = secret;
    const challenge = await request(server)
      .post('/auth/mfa/challenge')
      .set('Authorization', `Bearer ${access}`)
      .send({ factorId })
      .expect(200);
    const step = stepAt(Math.floor(Date.now() / 1000), 30);
    const code = hotp(base32Decode(secret), step, { algorithm: 'SHA1', digits: 6, period: 30 });
    const verify = await request(server)
      .post('/auth/mfa/verify')
      .set('Authorization', `Bearer ${access}`)
      .send({ factorId, challengeId: challenge.body.data.challengeId, code })
      .expect(200);
    expect(verify.body.data).toEqual({ verified: true, aal: 'aal2' });

    // replay do mesmo passo: 409
    const secondChallenge = await request(server)
      .post('/auth/mfa/challenge')
      .set('Authorization', `Bearer ${access}`)
      .send({ factorId })
      .expect(200);
    await request(server)
      .post('/auth/mfa/verify')
      .set('Authorization', `Bearer ${access}`)
      .send({ factorId, challengeId: secondChallenge.body.data.challengeId, code })
      .expect(409);

    // a sessão lê o estado do DB: mfa virou true/aal2 mesmo com access antigo
    const sessionAfter = await request(server)
      .get('/auth/session')
      .set('Authorization', `Bearer ${access}`)
      .expect(200);
    expect(sessionAfter.body.data).toMatchObject({ mfa: true, aal: 'aal2' });

    // refresh rotativo
    const rotated = await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: refresh })
      .expect(200);
    expect(loginResponse.safeParse(rotated.body).success).toBe(true);
    const newAccess = rotated.body.data.accessToken as string;
    const newRefresh = rotated.body.data.refreshToken as string;
    expect(newRefresh).not.toBe(refresh);

    // logout revoga jti + família; access deixa de valer
    await request(server)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${newAccess}`)
      .send({ refreshToken: newRefresh })
      .expect(200);
    const afterLogout = await request(server)
      .get('/auth/session')
      .set('Authorization', `Bearer ${newAccess}`)
      .expect(403);
    expect(afterLogout.body).toEqual({ version: 'v1', error: 'operator-session-denied' });

    // refresh da família revogada (e o antigo já rotacionado) não renova
    await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: refresh })
      .expect(401);
    await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: newRefresh })
      .expect(401);

    // sem token
    await request(server).get('/auth/session').expect(401);
  });

  it('whenLoginWithVerifiedFactor_thenSessionIsAal1UntilTotpOfThatSession', async () => {
    const server = app.getHttpServer();
    expect(totpSecret.length).toBeGreaterThan(0);

    // Fator já verificado NÃO promove o login: nova família nasce aal1.
    const login = await request(server)
      .post('/auth/login')
      .send({ email, password })
      .expect(200);
    const access = login.body.data.accessToken as string;
    const refresh = login.body.data.refreshToken as string;
    const session = await request(server)
      .get('/auth/session')
      .set('Authorization', `Bearer ${access}`)
      .expect(200);
    expect(session.body.data).toMatchObject({ id: sub, mfa: false, aal: 'aal1' });

    // Shell/proteção exige TOTP desta sessão (rota guarded continua 403 em aal1).
    await request(server)
      .get('/auth/check')
      .set('Authorization', `Bearer ${access}`)
      .expect(403);

    const factors = await request(server)
      .get('/auth/mfa/factors')
      .set('Authorization', `Bearer ${access}`)
      .expect(200);
    const factorId = factors.body.data[0].id as string;
    const challenge = await request(server)
      .post('/auth/mfa/challenge')
      .set('Authorization', `Bearer ${access}`)
      .send({ factorId })
      .expect(200);
    const nextStep = stepAt(Math.floor(Date.now() / 1000), 30) + 1;
    const code = hotp(base32Decode(totpSecret), nextStep, {
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });
    await request(server)
      .post('/auth/mfa/verify')
      .set('Authorization', `Bearer ${access}`)
      .send({ factorId, challengeId: challenge.body.data.challengeId, code })
      .expect(200);

    // Só o rotate posterior a verify emite aal2, e ele é preservado.
    const rotated = await request(server)
      .post('/auth/refresh')
      .send({ refreshToken: refresh })
      .expect(200);
    const newAccess = rotated.body.data.accessToken as string;
    const newRefresh = rotated.body.data.refreshToken as string;
    const sessionAfter = await request(server)
      .get('/auth/session')
      .set('Authorization', `Bearer ${newAccess}`)
      .expect(200);
    expect(sessionAfter.body.data).toMatchObject({ mfa: true, aal: 'aal2' });

    // Logout revoga a família e o jti.
    await request(server)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${newAccess}`)
      .send({ refreshToken: newRefresh })
      .expect(200);
    await request(server)
      .get('/auth/session')
      .set('Authorization', `Bearer ${newAccess}`)
      .expect(403);
  });
});
