import { createHmac, timingSafeEqual } from 'node:crypto';

/** RFC 6238 §5.2: no máximo 1 passo de deriva para frente/trás. */
export const TOTP_WINDOW_STEPS = 1;

export type TotpAlgorithm = 'SHA1' | 'SHA256' | 'SHA512';

export interface TotpParams {
  readonly algorithm: TotpAlgorithm;
  readonly digits: number;
  readonly period: number;
}

/** Parâmetros do autenticador TOTP padrão (compatível com o fator existente). */
export const DEFAULT_TOTP_PARAMS: TotpParams = {
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
};

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(value: string): Buffer {
  const normalized = value.replace(/=+$/g, '').toUpperCase();
  const bytes: number[] = [];
  let bits = 0;
  let carry = 0;
  for (const char of normalized) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) throw new Error('segredo TOTP inválido');
    carry = (carry << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((carry >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** 20 bytes (160 bits) como o TOTP padrão; CSPRNG do adapter injeta o valor. */
export function generateTotpSecret(random: Buffer): string {
  return base32Encode(random);
}

export function stepAt(atSeconds: number, period: number): number {
  return Math.floor(atSeconds / period);
}

export function hotp(secret: Buffer, counter: number, params: TotpParams): string {
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac(params.algorithm.toLowerCase(), secret)
    .update(counterBuffer)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    (((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff)) >>>
    0;
  return String(binary % 10 ** params.digits).padStart(params.digits, '0');
}

export type TotpVerifyResult =
  | { readonly status: 'valid'; readonly step: number }
  | { readonly status: 'invalid' }
  | { readonly status: 'replay' };

/**
 * Aceita `step-1`, `step` ou `step+1` e recusa passo já usado
 * (`lastUsedStep`), o replay guard persistido em `operator_mfa_secrets`.
 */
export function verifyTotp(input: {
  secret: Buffer;
  code: string;
  params: TotpParams;
  atSeconds: number;
  lastUsedStep: number | null;
}): TotpVerifyResult {
  if (!new RegExp(`^\\d{${input.params.digits}}$`).test(input.code)) {
    return { status: 'invalid' };
  }
  const current = stepAt(input.atSeconds, input.params.period);
  for (const delta of [0, -1, 1]) {
    const step = current + delta;
    if (step < 0) continue;
    const expected = hotp(input.secret, step, input.params);
    const matches =
      expected.length === input.code.length &&
      timingSafeEqual(Buffer.from(expected), Buffer.from(input.code));
    if (!matches) continue;
    if (input.lastUsedStep !== null && step <= input.lastUsedStep) {
      return { status: 'replay' };
    }
    return { status: 'valid', step };
  }
  return { status: 'invalid' };
}

/** URI otpauth sem PII: emissor e conta fixos, parâmetros do fator persistidos. */
export function otpauthUri(
  secret: string,
  params: TotpParams,
  issuer: string,
  account: string,
): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: params.algorithm,
    digits: String(params.digits),
    period: String(params.period),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}
