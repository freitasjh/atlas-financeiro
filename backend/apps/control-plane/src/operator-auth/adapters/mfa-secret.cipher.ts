import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EncryptedSecret, TotpCipher } from '../domain/ports';
import type { MfaFactorRecord } from '../domain/types';

const IV_BYTES = 12;
const ALGORITHM = 'aes-256-gcm';

interface MfaKeyring {
  readonly keys: ReadonlyMap<string, Buffer>;
  readonly activeKid: string;
}

/**
 * AES-256-GCM na aplicação (D-03): nonce único por registro, tag autenticada e
 * `key_id` por linha para rotação. Chaves vêm de env de ops; nunca do repo.
 */
@Injectable()
export class AesGcmTotpCipher implements TotpCipher {
  constructor(private readonly config: ConfigService) {}

  private keyring(): MfaKeyring {
    const raw = this.config.get<string>('CONTROL_PLANE_MFA_KEYS');
    const activeKid = this.config.get<string>('CONTROL_PLANE_MFA_ACTIVE_KEY_ID');
    if (raw === undefined || raw.length === 0 || activeKid === undefined) {
      throw new Error('chave MFA ausente');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('mapa de chaves MFA inválido');
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('mapa de chaves MFA inválido');
    }
    const record = parsed as Record<string, unknown>;
    if (typeof record[activeKid] !== 'string') throw new Error('chave MFA ativa ausente');
    const keys = new Map<string, Buffer>();
    for (const [kid, value] of Object.entries(record)) {
      if (typeof value !== 'string') throw new Error('chave MFA inválida');
      const key = Buffer.from(value, 'base64');
      if (key.length !== 32) throw new Error('chave MFA inválida');
      keys.set(kid, key);
    }
    return { keys, activeKid };
  }

  encrypt(secret: string): EncryptedSecret {
    const { keys, activeKid } = this.keyring();
    const key = keys.get(activeKid);
    if (key === undefined) throw new Error('chave MFA ativa ausente');
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return { secretCiphertext: ciphertext, iv, tag: cipher.getAuthTag(), keyId: activeKid };
  }

  decrypt(record: Pick<MfaFactorRecord, 'secretCiphertext' | 'iv' | 'tag' | 'keyId'>): string {
    const { keys } = this.keyring();
    const key = keys.get(record.keyId);
    if (key === undefined) throw new Error('chave MFA desconhecida');
    const decipher = createDecipheriv(ALGORITHM, key, record.iv);
    decipher.setAuthTag(record.tag);
    return Buffer.concat([
      decipher.update(record.secretCiphertext),
      decipher.final(),
    ]).toString('utf8');
  }
}
