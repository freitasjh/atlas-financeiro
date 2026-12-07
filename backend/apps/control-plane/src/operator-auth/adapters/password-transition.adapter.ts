import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import {
  hashPasswordForMigration,
  needsRehash as scryptNeedsRehash,
  verifyPasswordForLogin,
} from '@security/password-hasher';
import { CONTROL_PLANE_DB, type NamedDatabase } from '../../database/database.tokens';
import type { PasswordVerifier } from '../domain/ports';

/**
 * D-02: bcrypt só na janela transitória, verificado pelo `crypt()` do pgcrypto
 * no banco do control-plane (mesmo mecanismo já usado nos seeds Supabase).
 * Nunca há reimplementação manual de bcrypt nem segundo hasher scrypt.
 */
@Injectable()
export class TransitionalPasswordVerifier implements PasswordVerifier {
  private readonly pool: Pool;
  private dummyHash?: Promise<string>;

  constructor(@Inject(CONTROL_PLANE_DB) named: NamedDatabase) {
    this.pool = named.pool;
  }

  classify(stored: string): 'scrypt' | 'bcrypt' | 'unknown' {
    if (stored.startsWith('scrypt$')) return 'scrypt';
    if (/^\$2[aby]\$/.test(stored)) return 'bcrypt';
    return 'unknown';
  }

  async verify(password: string, stored: string): Promise<boolean> {
    const kind = this.classify(stored);
    if (kind === 'scrypt') return verifyPasswordForLogin(password, stored);
    if (kind === 'bcrypt') {
      const result = await this.pool.query('SELECT crypt($1, $2) = $2 AS ok', [password, stored]);
      return result.rows[0]?.ok === true;
    }
    return false;
  }

  needsRehash(stored: string): boolean {
    if (this.classify(stored) !== 'scrypt') return true;
    return scryptNeedsRehash(stored);
  }

  hashForMigration(password: string): Promise<string> {
    return hashPasswordForMigration(password);
  }

  /** Derivação descartável para não distinguir operador inexistente por tempo. */
  async verifyDummy(password: string): Promise<void> {
    this.dummyHash ??= hashPasswordForMigration(randomBytes(24).toString('hex'));
    const stored = await this.dummyHash;
    try {
      await verifyPasswordForLogin(password, stored);
    } catch {
      // descartável: o resultado nunca autoriza nada
    }
  }
}
