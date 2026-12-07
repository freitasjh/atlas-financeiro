import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../src/app.module';
import { SESSION_STORE, createInMemorySessionStore } from '../src/auth/session-store';
import { MFA_REQUIRED_ROLES } from '../src/auth/session-store';
import { CONTROL_PLANE_DB } from '../src/database/database.tokens';
import { OperatorAuthFacade } from '../src/operator-auth/public/operator-auth.facade';
import { configureEnv, createTestApp, signToken, type TestEnv } from './support/setup';

const SUB = '11111111-1111-4111-8111-111111111111';

describe('papel único e sessão do operador (RF-07)', () => {
  let app: INestApplication;
  let env: TestEnv;

  beforeAll(async () => {
    env = configureEnv();
    const sessions = createInMemorySessionStore();
    sessions.enrollMfa(SUB);
    const facade = {
      session: async (sub: string) => ({
        id: sub,
        role: 'super_admin',
        mfa: true,
        aal: 'aal2' as const,
      }),
      listFactors: async () => [],
    };
    app = await createTestApp(
      AppModule,
      CONTROL_PLANE_DB,
      {
        token: CONTROL_PLANE_DB,
        schema: 'control_plane',
        role: 'control_plane_app_role',
        probe: vi.fn(async () => true),
      },
      [
        { token: SESSION_STORE, value: sessions },
        { token: OperatorAuthFacade, value: facade },
      ],
    );
  });

  afterAll(async () => {
    await app?.close();
  });

  it('whenSuperAdminWithMfa_thenSessionHasOnlyIdRoleMfaAal', async () => {
    const token = signToken(env, { sub: SUB, role: 'super_admin', mfa: true });
    const response = await request(app.getHttpServer())
      .get('/auth/session')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body).toEqual({
      version: 'v1',
      data: { id: SUB, role: 'super_admin', mfa: true, aal: 'aal2' },
    });
    expect(JSON.stringify(response.body)).not.toMatch(/@|email|name|superadmin/);
  });

  it('whenMfaPending_thenBootstrapRoutesReachable', async () => {
    const token = signToken(env, { sub: SUB, role: 'super_admin', mfa: false });
    await request(app.getHttpServer())
      .get('/auth/mfa/factors')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
  });

  it('whenMfaPendingOnProtectedRoute_then403Denied', async () => {
    const token = signToken(env, { sub: SUB, role: 'super_admin', mfa: false });
    const response = await request(app.getHttpServer())
      .get('/auth/check')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
    expect(JSON.stringify(response.body)).not.toMatch(/token|secret|@/);
  });

  it('whenNoToken_then401NamedEnvelope', async () => {
    const response = await request(app.getHttpServer()).get('/auth/session').expect(401);
    expect(response.body).toEqual({ version: 'v1', error: 'operator-session-denied' });
  });

  it('whenRoleNotAllowed_then403FromRolesGuard', async () => {
    const token = signToken(env, { sub: SUB, role: 'viewer', mfa: true });
    await request(app.getHttpServer())
      .get('/auth/check')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('whenRolesDeclared_thenSuperAdminIsTheOnlyMfaRequiredRole', () => {
    expect([...MFA_REQUIRED_ROLES]).toEqual(['super_admin']);
  });

  it('whenControlPlaneSourcesScanned_thenNoSuperadminSpelling', () => {
    const root = path.resolve(__dirname, '../src');
    const hits: string[] = [];
    const walk = (directory: string): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts') && readFileSync(full, 'utf8').includes('superadmin')) {
          hits.push(path.relative(root, full));
        }
      }
    };
    walk(root);
    expect(hits).toEqual([]);
  });
});
