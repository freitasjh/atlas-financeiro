import { describe, expect, it } from 'vitest';
import {
  findRecoveryMatch,
  isRecoveryConfirmationConfirmed,
  normalizeRecoveryCode,
  recoveryCodeFromBytes,
  recoveryHashesEqual,
} from '../src/operator-auth/recovery-codes/domain/recovery-codes';
import type { RecoveryCodeRow } from '../src/operator-auth/recovery-codes/domain/types';

describe('domínio puro dos recovery-codes (RF-06/RF-08, spike S-E3 desenho)', () => {
  it('whenBytesKnown_thenBase32Lower24ExactVectors', () => {
    expect(recoveryCodeFromBytes(new Uint8Array(15))).toBe('a'.repeat(24));
    expect(recoveryCodeFromBytes(new Uint8Array(15).fill(0xff))).toBe('7'.repeat(24));
    const code = recoveryCodeFromBytes(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]));
    expect(code).toMatch(/^[a-z2-7]{24}$/);
  });

  it('whenCodeMessy_thenNormalizedLowerNoHyphenNoSpace', () => {
    expect(normalizeRecoveryCode('ABCD-EFGH IJKL')).toBe('abcdefghijkl');
    expect(normalizeRecoveryCode('  ab-cd  ')).toBe('abcd');
  });

  it('whenConfirmationDiffers_thenNotConfirmedExactMatchOnly', () => {
    expect(isRecoveryConfirmationConfirmed('REVOGAR_CODIGOS_ATUAIS')).toBe(true);
    expect(isRecoveryConfirmationConfirmed('revogar_codigos_atuais')).toBe(false);
    expect(isRecoveryConfirmationConfirmed('REVOGAR_CODIGOS_ATUAIS ')).toBe(false);
    expect(isRecoveryConfirmationConfirmed(undefined)).toBe(false);
    expect(isRecoveryConfirmationConfirmed('')).toBe(false);
  });

  it('whenHashesCompared_thenNoEarlyExitOnAnyPath', () => {
    const rows: RecoveryCodeRow[] = Array.from({ length: 10 }, (_, i) => ({
      id: `id-${i}`,
      codeHash: `${i}`.repeat(64),
      usedAt: null,
    }));
    // Match na PRIMEIRA linha: a varredura ainda percorre as 10 linhas e os
    // 64 caracteres de cada hash (640 comparações de caractere).
    let comparisons = 0;
    const counting = (left: string, right: string): boolean => {
      comparisons += 1;
      return left === right;
    };
    const matchFirst = findRecoveryMatch(rows, '0'.repeat(64), counting);
    expect(matchFirst?.id).toBe('id-0');
    expect(comparisons).toBe(640);

    comparisons = 0;
    const noMatch = findRecoveryMatch(rows, 'z'.repeat(64), counting);
    expect(noMatch).toBeUndefined();
    expect(comparisons).toBe(640);
  });

  it('whenHashLengthsDiffer_thenNotEqualStillFullScan', () => {
    expect(recoveryHashesEqual('abc', 'abc')).toBe(true);
    expect(recoveryHashesEqual('abc', 'abd')).toBe(false);
    expect(recoveryHashesEqual('abc', 'abcd')).toBe(false);
    expect(recoveryHashesEqual('abcd', 'abc')).toBe(false);
  });
});
