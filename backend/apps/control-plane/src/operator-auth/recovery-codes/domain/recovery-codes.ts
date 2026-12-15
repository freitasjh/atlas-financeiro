/**
 * Regras puras dos recovery-codes (sem framework, sem driver, sem SQL):
 * normalização, encoding base32 do segredo, confirmação textual e
 * comparação de hashes SEM early-exit (equivalente prático do XOR legado,
 * desenho lavrado p/ revisão de segurança — premissa P-E5 do spike S-E3).
 */
import type { RecoveryCodeRow } from './types';

export const RECOVERY_CONFIRMATION_TOKEN = 'REVOGAR_CODIGOS_ATUAIS' as const;
export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_MAX_FAILED = 5;

const BASE32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

/** Normalização congelada: minúsculas, sem hífens nem whitespace. */
export function normalizeRecoveryCode(raw: string): string {
  return raw.toLowerCase().replace(/[-\s]/g, '');
}

export function isRecoveryConfirmationConfirmed(value: string | undefined): boolean {
  return value === RECOVERY_CONFIRMATION_TOKEN;
}

/** 15 bytes aleatórios para 24 caracteres base32 minúsculos (120 bits). */
export function recoveryCodeFromBytes(bytes: Uint8Array): string {
  let bits = 0;
  let bitCount = 0;
  let out = '';
  for (const byte of bytes) {
    bits = (bits << 8) | byte;
    bitCount += 8;
    while (bitCount >= 5) {
      bitCount -= 5;
      const index = (bits >> bitCount) & 31;
      out += BASE32_ALPHABET[index];
    }
  }
  if (bitCount > 0) {
    out += BASE32_ALPHABET[(bits << (5 - bitCount)) & 31];
  }
  return out;
}

/**
 * Igualdade de hashes sem early-exit: percorre todos os caracteres dos dois
 * valores acumulando XOR; comprimento divergente entra na acumulação.
 */
export function recoveryHashesEqual(
  a: string,
  b: string,
  equalAt?: (left: string, right: string) => boolean,
): boolean {
  const equal = equalAt ?? ((left: string, right: string) => left === right);
  let acc = a.length === b.length ? 0 : 1;
  const limit = Math.max(a.length, b.length);
  for (let i = 0; i < limit; i += 1) {
    const left = i < a.length ? a[i] : '';
    const right = i < b.length ? b[i] : '';
    if (!equal(left, right)) acc = 1;
  }
  return acc === 0;
}

/**
 * Procura o código do candidato percorrendo TODOS os hashes do set em todo
 * caminho (posição do match não encurta a varredura). `equalAt` é injetável
 * só para provar a varredura completa em teste (spike S-E3).
 */
export function findRecoveryMatch(
  rows: readonly RecoveryCodeRow[],
  candidateHash: string,
  equalAt?: (left: string, right: string) => boolean,
): RecoveryCodeRow | undefined {
  let match: RecoveryCodeRow | undefined;
  for (const row of rows) {
    if (recoveryHashesEqual(candidateHash, row.codeHash, equalAt)) {
      match = row;
    }
  }
  return match;
}
