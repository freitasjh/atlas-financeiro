import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { Pool, type PoolConfig } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { ADMIN_AUTH_PORT } from '../src/admin-invites/adapters/tokens';
import { SupabaseAuthAdapter } from '../src/admin-invites/adapters/auth/supabase-auth.adapter';
import { AuthUserNotFoundError } from '../src/admin-invites/domain/errors';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

/**
 * IT PG/Auth real local (55322/55321): convite→pendente, cota/throttle via
 * HTTP fake na suíte irmã, delete+retry, 2 donos. Fixture descartável com
 * limpeza; migration 016 aplicada 2× (idempotente). E2 aberto; D-06 BLOQUEADO.
 */
const IT_ENABLED = process.env.ADMIN_INVITE_IT !== '0';

function testPoolConfig(): PoolConfig {
  const url = process.env.ADMIN_INVITE_TEST_DATABASE_URL ?? process.env.ADMIN_READS_TEST_DATABASE_URL;
  if (url) return { connectionString: url };
  return {
    host: process.env.ADMIN_INVITE_TEST_DB_HOST ?? '127.0.0.1',
    port: Number(process.env.ADMIN_INVITE_TEST_DB_PORT ?? 55322),
    user: process.env.ADMIN_INVITE_TEST_DB_USER ?? 'postgres',
    password: process.env.ADMIN_INVITE_TEST_DB_PASSWORD ?? 'postgres',
    database: process.env.ADMIN_INVITE_TEST_DB_NAME ?? 'postgres',
  };
}

function localServiceRoleKey(): string {
  const fromEnv = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.ADMIN_INVITE_TEST_SERVICE_ROLE_KEY;
  if (fromEnv) return fromEnv;
  const out = execFileSync('supabase', ['status', '-o', 'json'], { encoding: 'utf8', timeout: 30_000 });
  const parsed = JSON.parse(out) as { SERVICE_ROLE_KEY?: string };
  if (!parsed.SERVICE_ROLE_KEY) throw new Error('service role local ausente');
  return parsed.SERVICE_ROLE_KEY;
}

const ADMIN = 'c1111111-1111-4111-8111-111111111111';
const QUOTA_ACTOR = 'c2222222-2222-4222-8222-222222222222';
const RACE_ACTOR = 'c4444444-4444-4444-8444-444444444444';
const OTHER = 'c3333333-3333-4333-8333-333333333333';

type Row = Record<string, unknown>;

describe.skipIf(!IT_ENABLED)('admin-invites HTTP contra PG/Auth real local (RF-08..RF-11)', () => {
  let app: INestApplication;
  let env: TestEnv;
  let pool: Pool;
  let failNextDelete = false;
  const createdUserIds = new Set<string>();
  const createdEmails = new Set<string>();
  const createdTenantIds = new Set<string>();
  const deleteCalls: string[] = [];
  const inviteCalls: string[] = [];
  let emailSeq = 0;

  const freshEmail = () => {
    emailSeq += 1;
    const email = `invite.it.${Date.now()}.${emailSeq}@example.test`;
    createdEmails.add(email);
    return email;
  };

  async function insertAuthUser(email: string, opts: { deleted?: boolean; banned?: boolean; profile?: boolean } = {}): Promise<string> {
    const id = randomUUID();
    createdUserIds.add(id);
    await pool.query(
      `INSERT INTO auth.users (id, email, deleted_at, banned_until)
       VALUES ($1,$2,CASE WHEN $3::boolean THEN now() END,CASE WHEN $4::boolean THEN now()+interval '1 day' END)`,
      [id, email, opts.deleted ?? false, opts.banned ?? false],
    );
    // Trigger de auth.users cria a profile; o caso sem-profile apaga a linha.
    await pool.query('INSERT INTO public.profiles (id) VALUES ($1) ON CONFLICT (id) DO NOTHING', [id]);
    if (opts.profile === false) {
      await pool.query('DELETE FROM public.categories WHERE user_id=$1', [id]);
      await pool.query('DELETE FROM public.profiles WHERE id=$1', [id]);
    }
    return id;
  }

  async function seedRequested(actor: string, target: string): Promise<void> {
    await pool.query(
      `INSERT INTO public.admin_audit (actor_id, target_id, tenant_id, action, reason)
       VALUES ($1,$2,NULL,'other','tenant_onboard_invite_requested')`,
      [actor, target],
    );
  }

  async function auditRows(target: string): Promise<Row[]> {
    const { rows } = await pool.query(
      `SELECT actor_id, target_id, tenant_id, action, reason FROM public.admin_audit WHERE target_id=$1 ORDER BY at ASC, id ASC`,
      [target],
    );
    return rows as Row[];
  }

  async function isPending(target: string): Promise<boolean> {
    const { rows } = await pool.query(
      `SELECT EXISTS (
         SELECT 1 FROM public.admin_audit a
         WHERE a.target_id=$1 AND a.action='other' AND a.reason='tenant_onboard_invite_requested'
           AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=a.target_id)
           AND NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.owner_user_id=a.target_id AND t.subscription_status<>'canceled')
           AND NOT EXISTS (SELECT 1 FROM public.admin_audit c WHERE c.target_id=a.target_id AND c.action='other' AND c.reason='tenant_onboard_invite_cancelled' AND c.at > (SELECT max(a2.at) FROM public.admin_audit a2 WHERE a2.target_id=a.target_id AND a2.action='other' AND a2.reason='tenant_onboard_invite_requested'))
       ) AS pending`,
      [target],
    );
    return (rows as Row[])[0]?.pending === true;
  }

  async function authUserByEmail(email: string): Promise<Row | undefined> {
    const { rows } = await pool.query('SELECT id::text AS id FROM auth.users WHERE email=$1 ORDER BY created_at DESC LIMIT 1', [email]);
    return (rows as Row[])[0];
  }

  const tokenFor = (sub: string, role = 'super_admin', mfa = true) =>
    signToken(env, { sub, role, mfa });
  const authFor = (sub: string) => ({ Authorization: `Bearer ${tokenFor(sub)}` });

  let ipSeq = 0;
  const freshIp = () => `203.0.113.${(ipSeq += 1)}`;
  const invite = (sub: string, email: string) =>
    request(app.getHttpServer()).post('/admin/writes/invites').set(authFor(sub)).set('X-Forwarded-For', freshIp()).send({ email });
  const deletion = (sub: string, target: string) =>
    request(app.getHttpServer()).delete(`/admin/writes/invites/${target}`).set(authFor(sub));

  beforeAll(async () => {
    env = configureEnv();
    process.env.SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:55321';
    process.env.SUPABASE_SERVICE_ROLE_KEY = localServiceRoleKey();
    pool = new Pool(testPoolConfig());
    await pool.query('SELECT 1');

    // Migration 016 idempotente 2× sobre o catálogo local. Suítes IT rodam
    // em paralelo sobre o mesmo banco/papel: retry absorve o DDL concorrente
    // das suítes irmãs (o arquivo é transacional e idempotente).
    const sql016 = readFileSync(
      path.resolve(__dirname, '../../../migrations/016_control_plane_admin_invites.sql'),
      'utf8',
    );
    for (let attempt = 0; attempt < 2; attempt += 1) {
      for (let retry = 0; retry < 6; retry += 1) {
        try {
          await pool.query(sql016);
          break;
        } catch (error) {
          if (retry === 5) throw error;
          await new Promise((resolve) => setTimeout(resolve, 250 * (retry + 1)));
        }
      }
    }

    const sessions = createInMemorySessionStore();
    for (const sub of [ADMIN, QUOTA_ACTOR, RACE_ACTOR, OTHER]) sessions.enrollMfa(sub);

    const realAdapter = new SupabaseAuthAdapter({
      get: (name: string) => process.env[name],
    } as never);
    const wrappedPort = {
      inviteUserByEmail: async (email: string) => {
        inviteCalls.push('invite');
        return realAdapter.inviteUserByEmail(email);
      },
      deleteUser: async (userId: string) => {
        deleteCalls.push(userId);
        if (failNextDelete) {
          failNextDelete = false;
          throw new Error('injected-delete-failure');
        }
        return realAdapter.deleteUser(userId);
      },
    };

    app = await createTestApp(
      AppModule,
      CONTROL_PLANE_DB,
      {
        token: CONTROL_PLANE_DB,
        schema: 'control_plane',
        role: 'control_plane_app_role',
        url: '',
        pool,
        probe: vi.fn(async () => true),
      },
      [
        { token: SESSION_STORE, value: sessions },
        { token: ADMIN_AUTH_PORT, value: wrappedPort },
      ],
    );
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    if (pool) {
      try {
        for (const tenantId of createdTenantIds) {
          await pool.query('ALTER TABLE public.contract_acceptances DISABLE TRIGGER contract_acceptances_immutable');
          await pool.query('DELETE FROM public.admin_audit WHERE tenant_id=$1', [tenantId]);
          await pool.query('DELETE FROM public.tenant_members WHERE tenant_id=$1', [tenantId]);
          await pool.query('DELETE FROM public.contract_acceptances WHERE tenant_id=$1', [tenantId]);
          await pool.query('DELETE FROM public.tenants WHERE id=$1', [tenantId]);
          await pool.query('ALTER TABLE public.contract_acceptances ENABLE TRIGGER contract_acceptances_immutable');
        }
        for (const actor of [ADMIN, QUOTA_ACTOR, RACE_ACTOR]) {
          await pool.query(`DELETE FROM public.admin_audit WHERE actor_id=$1 AND reason IN ('tenant_onboard_invite_requested','tenant_onboard_invite_cancelled')`, [actor]);
        }
        for (const id of createdUserIds) {
          await pool.query('DELETE FROM public.admin_audit WHERE target_id=$1', [id]);
          await pool.query('DELETE FROM public.categories WHERE user_id=$1', [id]);
          await pool.query('DELETE FROM public.profiles WHERE id=$1', [id]);
          await pool.query('DELETE FROM auth.users WHERE id=$1', [id]);
        }
        for (const email of createdEmails) {
          const row = await authUserByEmail(email);
          if (row) {
            const id = String(row.id);
            await pool.query('DELETE FROM public.admin_audit WHERE target_id=$1', [id]);
            await pool.query('DELETE FROM public.categories WHERE user_id=$1', [id]);
            await pool.query('DELETE FROM public.profiles WHERE id=$1', [id]);
            await pool.query('DELETE FROM auth.users WHERE id=$1', [id]);
          }
        }
      } finally {
        await pool.end();
      }
    }
  });

  it('whenAdapterAlone_thenInviteCreatesProfileAndDeleteDistinguishesAbsent', async () => {
    const adapter = new SupabaseAuthAdapter({ get: (name: string) => process.env[name] } as never);
    const email = freshEmail();
    const id = await adapter.inviteUserByEmail(email);
    createdUserIds.add(id);
    expect(id).toMatch(/^[0-9a-f-]{36}$/i);
    const profile = await pool.query('SELECT 1 FROM public.profiles WHERE id=$1', [id]);
    expect(profile.rows).toHaveLength(1);
    await adapter.deleteUser(id);
    const gone = await pool.query('SELECT 1 FROM auth.users WHERE id=$1', [id]);
    expect(gone.rows).toHaveLength(0);
    await expect(adapter.deleteUser(id)).rejects.toBeInstanceOf(AuthUserNotFoundError);
  }, 30_000);

  it('whenNewEmail_then200InvitedTrailAndVisiblePending', async () => {
    const email = freshEmail();
    const response = await invite(ADMIN, email).expect(200);
    expect(response.body.data.state).toBe('invited');
    const userId = String(response.body.data.userId);
    createdUserIds.add(userId);
    const auth = await authUserByEmail(email);
    expect(String(auth?.id)).toBe(userId);
    const rows = await auditRows(userId);
    const requested = rows.filter((r) => r.reason === 'tenant_onboard_invite_requested');
    expect(requested).toHaveLength(1);
    expect(requested[0].actor_id).toBe(ADMIN);
    expect(requested[0].tenant_id).toBeNull();
    expect(requested[0].action).toBe('other');
    expect(await isPending(userId)).toBe(true);
  }, 30_000);

  it('whenRetryUnder60Min_thenExistingSameIdNoSecondUserNoSecondTrail', async () => {
    const email = freshEmail();
    const first = await invite(ADMIN, email).expect(200);
    const userId = String(first.body.data.userId);
    createdUserIds.add(userId);
    const second = await invite(ADMIN, email).expect(200);
    expect(second.body.data).toEqual({ userId, state: 'existing' });
    const count = await pool.query('SELECT count(*)::int AS n FROM auth.users WHERE email=$1', [email]);
    expect(count.rows[0].n).toBe(1);
    const requested = (await auditRows(userId)).filter((r) => r.reason === 'tenant_onboard_invite_requested');
    expect(requested).toHaveLength(1);
  }, 30_000);

  it('whenSoftDeleted_thenProviderRefusesReinviteNamed502AndWhenBanned_thenExisting', async () => {
    // Spike S-I2 (elo refutado pelo provedor): invite de e-mail soft-deleted
    // falha no provedor (unique de e-mail) — mesma chamada da borda legada,
    // mesmo 502 nomeado, 0 trilha, linha soft-deleted intacta.
    const softEmail = freshEmail();
    const softId = await insertAuthUser(softEmail, { deleted: true });
    const softRes = await invite(ADMIN, softEmail).expect(502);
    expect(softRes.body).toEqual({ version: 'v1', error: 'admin-invite-failed' });
    expect(JSON.stringify(softRes.body)).not.toContain(softEmail);
    const softRows = (await auditRows(softId)).filter((r) => r.reason === 'tenant_onboard_invite_requested');
    expect(softRows).toHaveLength(0);

    const bannedEmail = freshEmail();
    const bannedId = await insertAuthUser(bannedEmail, { banned: true });
    const bannedRes = await invite(ADMIN, bannedEmail).expect(200);
    expect(bannedRes.body.data).toEqual({ userId: bannedId, state: 'existing' });
  }, 30_000);

  it('whenExistingWithoutProfile_then500AndPreExistingNeverDeleted', async () => {
    const email = freshEmail();
    const id = await insertAuthUser(email, { profile: false });
    deleteCalls.length = 0;
    const response = await invite(ADMIN, email).expect(500);
    expect(response.body).toEqual({ version: 'v1', error: 'admin-invite-failed' });
    const still = await pool.query('SELECT 1 FROM auth.users WHERE id=$1', [id]);
    expect(still.rows).toHaveLength(1);
    expect(deleteCalls).not.toContain(id);
    expect(JSON.stringify(response.body)).not.toContain(email);
  }, 30_000);

  it('whenRecordInsertFailsAfterCreate_thenCreatedOrphanCompensated', async () => {
    // Falha escopada por ator+reason (trigger de fixture): revogar o INSERT
    // colidiria com os grants paralelos das outras suítes IT no mesmo papel.
    await pool.query(`
      CREATE OR REPLACE FUNCTION public.invite_it_fail_record() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'invite-it-injected-record-failure';
      END
      $$`);
    await pool.query(`DROP TRIGGER IF EXISTS invite_it_fail_record ON public.admin_audit`);
    await pool.query(`
      CREATE TRIGGER invite_it_fail_record BEFORE INSERT ON public.admin_audit
      FOR EACH ROW WHEN (NEW.actor_id = '${ADMIN}'::uuid AND NEW.reason = 'tenant_onboard_invite_requested')
      EXECUTE FUNCTION public.invite_it_fail_record()`);
    const email = freshEmail();
    try {
      const response = await invite(ADMIN, email).expect(500);
      expect(response.body).toEqual({ version: 'v1', error: 'admin-invite-failed' });
    } finally {
      await pool.query(`DROP TRIGGER IF EXISTS invite_it_fail_record ON public.admin_audit`);
      await pool.query(`DROP FUNCTION IF EXISTS public.invite_it_fail_record()`);
    }
    const auth = await authUserByEmail(email);
    expect(auth).toBeUndefined();
  }, 30_000);

  it('whenQuotaExhausted_then429NoUserAndCancelDoesNotReturnQuota', async () => {
    // 19 trilhas semeadas + 1 pendente real (alvo do cancel) = 20 na janela.
    const seededTargets: string[] = [];
    for (let i = 0; i < 19; i += 1) {
      const t = randomUUID();
      seededTargets.push(t);
      await seedRequested(QUOTA_ACTOR, t);
      createdUserIds.add(t);
    }
    const cancelEmail = freshEmail();
    const cancelTarget = (await invite(QUOTA_ACTOR, cancelEmail).expect(200)).body.data.userId as string;
    createdUserIds.add(cancelTarget);

    const blockedEmail = freshEmail();
    const blocked = await invite(QUOTA_ACTOR, blockedEmail).expect(429);
    expect(blocked.body).toEqual({ version: 'v1', error: 'invite-rate-limited' });
    expect(blocked.headers['retry-after']).toBe('60');
    expect(await authUserByEmail(blockedEmail)).toBeUndefined();

    // Cancelar NÃO devolve cota: após cancelar o pendente, novo convite segue 429.
    await deletion(QUOTA_ACTOR, cancelTarget).expect(200);
    const stillBlockedEmail = freshEmail();
    await invite(QUOTA_ACTOR, stillBlockedEmail).expect(429);
    expect(await authUserByEmail(stillBlockedEmail)).toBeUndefined();

    // Retry idempotente (dentro de 60 min, mas já cancelado) — reconvite grava de novo se houver cota;
    // aqui a cota segue cheia, então o record responde 429 sem duplicar usuário.
    const recount = await pool.query(
      `SELECT count(*)::int AS n FROM public.admin_audit WHERE actor_id=$1 AND action='other' AND reason='tenant_onboard_invite_requested' AND at > now() - interval '1 hour'`,
      [QUOTA_ACTOR],
    );
    expect(recount.rows[0].n).toBe(20);
  }, 60_000);

  it('whenConcurrentSameActorAtLimit_thenNeverAbove20Trails', async () => {
    for (let i = 0; i < 19; i += 1) {
      const t = randomUUID();
      await seedRequested(RACE_ACTOR, t);
      createdUserIds.add(t);
    }
    const [a, b] = await Promise.all([
      invite(RACE_ACTOR, freshEmail()),
      invite(RACE_ACTOR, freshEmail()),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([200, 429]);
    const recount = await pool.query(
      `SELECT count(*)::int AS n FROM public.admin_audit WHERE actor_id=$1 AND action='other' AND reason='tenant_onboard_invite_requested' AND at > now() - interval '1 hour'`,
      [RACE_ACTOR],
    );
    expect(recount.rows[0].n).toBe(20);
  }, 60_000);

  it('whenDeletePending_thenCancelTrailThenAuthGoneAndPendingGone', async () => {
    const email = freshEmail();
    const userId = String((await invite(ADMIN, email).expect(200)).body.data.userId);
    createdUserIds.add(userId);
    const response = await deletion(ADMIN, userId).expect(200);
    expect(response.body).toEqual({ version: 'v1', data: { ok: true } });
    expect(await authUserByEmail(email)).toBeUndefined();
    const cancelled = (await auditRows(userId)).filter((r) => r.reason === 'tenant_onboard_invite_cancelled');
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0].actor_id).toBe(ADMIN);
    expect(await isPending(userId)).toBe(false);
  }, 30_000);

  it('whenDeletePartialFailure_thenRetryCompletesOnlyDeleteSingleCancelTrail', async () => {
    const email = freshEmail();
    const userId = String((await invite(ADMIN, email).expect(200)).body.data.userId);
    createdUserIds.add(userId);
    failNextDelete = true;
    const first = await deletion(ADMIN, userId).expect(500);
    expect(first.body).toEqual({ version: 'v1', error: 'admin-invite-failed' });
    expect(await authUserByEmail(email)).toBeDefined();
    let cancelled = (await auditRows(userId)).filter((r) => r.reason === 'tenant_onboard_invite_cancelled');
    expect(cancelled).toHaveLength(1);

    await deletion(ADMIN, userId).expect(200);
    expect(await authUserByEmail(email)).toBeUndefined();
    cancelled = (await auditRows(userId)).filter((r) => r.reason === 'tenant_onboard_invite_cancelled');
    expect(cancelled).toHaveLength(1);
  }, 30_000);

  it('whenDeleteAlreadyAbsentAuthButCancelledTrail_then200Idempotent', async () => {
    const email = freshEmail();
    const userId = String((await invite(ADMIN, email).expect(200)).body.data.userId);
    createdUserIds.add(userId);
    await deletion(ADMIN, userId).expect(200);
    // Segunda chamada: cancel já gravado, usuário já ausente → continuação 200 sem nova trilha.
    const again = await deletion(ADMIN, userId).expect(200);
    expect(again.body).toEqual({ version: 'v1', data: { ok: true } });
    const cancelled = (await auditRows(userId)).filter((r) => r.reason === 'tenant_onboard_invite_cancelled');
    expect(cancelled).toHaveLength(1);
  }, 30_000);

  it('whenDeleteWithoutPending_then500AndPortUntouched', async () => {
    const ghost = randomUUID();
    deleteCalls.length = 0;
    const response = await deletion(ADMIN, ghost).expect(500);
    expect(response.body).toEqual({ version: 'v1', error: 'admin-invite-failed' });
    expect(deleteCalls).toEqual([]);
  }, 30_000);

  it('whenDeleteLinkedOwnerOrMember_then409ZeroWritesLinkIntact', async () => {
    const ownerEmail = freshEmail();
    const owner = await insertAuthUser(ownerEmail);
    const memberEmail = freshEmail();
    const member = await insertAuthUser(memberEmail);
    const tenantId = randomUUID();
    createdTenantIds.add(tenantId);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO public.tenants (id, kind, cpf, razao_social, owner_user_id, plan_id, subscription_status)
         VALUES ($1,'pf',$2,'Fixture Invite',$3,'pro','active')`,
        [tenantId, String(Math.floor(10000000000 + Math.random() * 89999999999)), owner],
      );
      await client.query(`INSERT INTO public.contract_acceptances (tenant_id, contract_version, user_id) VALUES ($1,'v1-fixture',$2)`, [tenantId, owner]);
      await client.query(`INSERT INTO public.tenant_members (tenant_id, user_id, role) VALUES ($1,$2,'owner'),($1,$3,'member')`, [tenantId, owner, member]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    await seedRequested(ADMIN, owner);
    await seedRequested(ADMIN, member);

    for (const target of [owner, member]) {
      const before = (await auditRows(target)).length;
      deleteCalls.length = 0;
      const response = await deletion(ADMIN, target).expect(409);
      expect(response.body, target).toEqual({ version: 'v1', error: 'invite-not-pending' });
      expect((await auditRows(target)).length).toBe(before);
      expect(deleteCalls).toEqual([]);
      const still = await pool.query('SELECT 1 FROM auth.users WHERE id=$1', [target]);
      expect(still.rows).toHaveLength(1);
    }
    const links = await pool.query('SELECT count(*)::int AS n FROM public.tenant_members WHERE tenant_id=$1', [tenantId]);
    expect(links.rows[0].n).toBe(2);
  }, 30_000);

  it('whenSecondOwnerOrMfaPending_then403And401NamedWithZeroWrites', async () => {
    const email = freshEmail();
    const before = await pool.query(`SELECT count(*)::int AS n FROM public.admin_audit WHERE actor_id=$1`, [OTHER]);
    const notAdmin = await request(app.getHttpServer()).post('/admin/writes/invites')
      .set('Authorization', `Bearer ${tokenFor(OTHER, 'operator', false)}`).set('X-Forwarded-For', freshIp()).send({ email }).expect(403);
    expect(notAdmin.body).toEqual({ version: 'v1', error: 'operator-not-admin' });
    const pending = await request(app.getHttpServer()).post('/admin/writes/invites')
      .set('Authorization', `Bearer ${tokenFor(ADMIN, 'super_admin', false)}`).set('X-Forwarded-For', freshIp()).send({ email: freshEmail() }).expect(403);
    expect(pending.body).toEqual({ version: 'v1', error: 'operator-mfa-required' });
    const noBearer = await request(app.getHttpServer()).delete(`/admin/writes/invites/${randomUUID()}`).expect(401);
    expect(noBearer.body).toEqual({ version: 'v1', error: 'operator-unauthenticated' });
    const after = await pool.query(`SELECT count(*)::int AS n FROM public.admin_audit WHERE actor_id=$1`, [OTHER]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
    expect(await authUserByEmail(email)).toBeUndefined();
  }, 30_000);

  it('whenForbiddenField_then400NamingBeforeAnyWrite', async () => {
    const email = freshEmail();
    const response = await request(app.getHttpServer()).post('/admin/writes/invites')
      .set(authFor(ADMIN)).set('X-Forwarded-For', freshIp())
      .send({ email, p_actor: ADMIN })
      .expect(400);
    expect(response.body).toEqual({ version: 'v1', error: 'admin-invite-invalid-request', field: 'p_actor' });
    expect(await authUserByEmail(email)).toBeUndefined();
  }, 30_000);
});
