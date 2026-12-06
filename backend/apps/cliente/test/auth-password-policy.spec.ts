import { describe, expect, it } from 'vitest';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  hashPassword,
  passwordCodePoints,
  verifyPassword,
} from '../src/auth/password-hasher';

describe('auth-flows — política de 15 code points (RF-09/D-09)', () => {
  it('whenPolicyRead_then15CodePointsAndCeilingAtLeast64', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(15);
    expect(MAX_PASSWORD_LENGTH).toBeGreaterThanOrEqual(64);
    const unicode = ['senha', '日本語', 'com', 'espaço'].join(' ');
    expect(passwordCodePoints(unicode)).toBe([...unicode].length);
  });

  it('whenUnicodeAndSpacesHashed_thenVerifyRoundTripsWithoutComposition', async () => {
    const password = ['senha', '日本語', 'com', 'espaço'].join(' ');
    const hash = await hashPassword(password);
    expect(hash).toMatch(/^scrypt\$ln=17,r=8,p=1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword(`${password}x`, hash)).toBe(false);
    await expect(hashPassword('abcdefghijklmno')).resolves.toMatch(/^scrypt\$ln=17/);
  });

  it('whenBoundariesCrossed_then14And65RejectedBeforeScrypt', async () => {
    expect(passwordCodePoints('a'.repeat(14))).toBe(14);
    await expect(hashPassword('a'.repeat(14))).rejects.toThrow(/15/);
    await expect(hashPassword('a'.repeat(65))).rejects.toThrow(/64/);
    await expect(verifyPassword('a'.repeat(14), 'scrypt$ln=17,r=8,p=1$00$00')).rejects.toThrow(/15/);
  });
});
