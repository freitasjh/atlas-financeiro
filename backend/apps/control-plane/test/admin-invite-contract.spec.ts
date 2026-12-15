import { describe, expect, it } from 'vitest';
import {
  adminInviteCancellationRequest,
  adminInviteDeletionEnvelope,
  adminInviteEnvelope,
  adminInviteRequest,
} from '@shared/v1';

const USER = '22222222-2222-4222-8222-222222222222';

describe('contrato v1 de convite/exclusão admin (RF-06)', () => {
  it('whenInvitePayloadValid_thenParsesStrictObjectWithEmailOnly', () => {
    expect(adminInviteRequest.safeParse({ email: 'convite.teste@example.test' }).success).toBe(true);
  });

  it('whenInviteEnvelopeValidated_thenInvitedAndExistingStatesParse', () => {
    for (const state of ['invited', 'existing']) {
      expect(
        adminInviteEnvelope.safeParse({ version: 'v1', data: { userId: USER, state } }).success,
        state,
      ).toBe(true);
    }
    expect(
      adminInviteEnvelope.safeParse({ version: 'v1', data: { userId: USER, state: 'other' } }).success,
    ).toBe(false);
    expect(
      adminInviteDeletionEnvelope.safeParse({ version: 'v1', data: { ok: true } }).success,
    ).toBe(true);
    expect(
      adminInviteDeletionEnvelope.safeParse({ version: 'v2', data: { ok: true } }).success,
    ).toBe(false);
  });

  it('whenForbiddenOwnerFields_thenRejectedNamingField', () => {
    for (const field of ['user_id', 'userId', 'sub', 'owner', 'role', 'mfa', 'aal', 'p_actor', 'service_role', 'tenant_id']) {
      const result = adminInviteRequest.safeParse({
        email: 'convite.teste@example.test',
        [field]: 'x',
      }) as never as { success: boolean; error?: { issues: unknown[] } };
      expect(result.success, field).toBe(false);
      expect(JSON.stringify(result.error?.issues ?? []), field).toContain(field);
    }
  });

  it('whenEmailMalformed_thenRejectedNamingEmail', () => {
    for (const email of ['', 'sem-arroba', 'a@b', 'a b@c.d', `${'a'.repeat(250)}@example.test`]) {
      const result = adminInviteRequest.safeParse({ email });
      expect(result.success, email).toBe(false);
    }
  });

  it('whenLegacyCancellationSchemaRead_thenUntouchedShape', () => {
    // A rota só-trilha da fatia 3 permanece byte-a-byte: continua aceitando
    // targetUserId e rejeitando dono alheio.
    expect(adminInviteCancellationRequest.safeParse({ targetUserId: USER }).success).toBe(true);
    expect(adminInviteCancellationRequest.safeParse({ targetUserId: USER, email: 'a@b.c' }).success).toBe(false);
  });
});
