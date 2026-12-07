import { describe, expect, it } from 'vitest';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  hashPassword,
  hashPasswordForMigration,
  needsRehash,
  parsePasswordHash,
  verifyPassword,
  verifyPasswordForLogin,
} from '../password-hasher';

const PASSWORD = ['senha', 'do', 'teste', '15'].join('-');

describe('libs/security — hasher scrypt (Q-02)', () => {
  it('whenPasswordHashed_thenFormatCarriesOwaspParameters', async () => {
    const first = await hashPassword(PASSWORD);
    const second = await hashPassword(PASSWORD);

    expect(first).toMatch(/^scrypt\$ln=17,r=8,p=1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    const parsed = parsePasswordHash(first);
    expect(parsed.ln).toBe(17);
    expect(parsed.r).toBe(8);
    expect(parsed.p).toBe(1);
    expect(parsed.salt.toString('hex')).not.toBe(parsePasswordHash(second).salt.toString('hex'));
    expect(await verifyPassword(PASSWORD, first)).toBe(true);
    expect(await verifyPassword(`${PASSWORD}x`, first)).toBe(false);
  });

  it('whenPasswordTooShort_thenRejectedBeforeScrypt', async () => {
    expect(MIN_PASSWORD_LENGTH).toBe(15);
    expect(MAX_PASSWORD_LENGTH).toBe(64);
    await expect(hashPassword('curta')).rejects.toThrow(/15/);
    await expect(verifyPassword('curta', 'scrypt$ln=17,r=8,p=1$aa$bb')).rejects.toThrow(/15/);
  });

  it('whenLegacyShortPassword_thenLoginVerificationStillDerives', async () => {
    const legacy = 'curta';
    const stored = await hashPasswordForMigration(legacy);
    expect(await verifyPasswordForLogin(legacy, stored)).toBe(true);
    expect(await verifyPasswordForLogin('outra', stored)).toBe(false);
    // política continua valendo na criação/troca
    await expect(hashPassword(legacy)).rejects.toThrow(/15/);
  });

  it('whenStoredParametersAreOutdated_thenRehashRequired', () => {
    const old = 'scrypt$ln=14,r=8,p=1$' + 'ab'.repeat(16) + '$' + 'cd'.repeat(64);
    expect(needsRehash(old)).toBe(true);
    expect(needsRehash('scrypt$ln=17,r=8,p=1$' + 'ab'.repeat(16) + '$' + 'cd'.repeat(64))).toBe(false);
    expect(needsHashGarbage()).toBe(true);
  });
});

function needsHashGarbage(): boolean {
  return needsRehash('bcrypt$qualquer');
}
