import { randomUUID } from 'node:crypto';
import { decideRefreshTransition, hashRefreshToken } from '@security/refresh-token';
import type {
  AuthTtlConfig,
  Clock,
  MfaRepository,
  OperatorRepository,
  PasswordVerifier,
  RefreshRepository,
  RotateRefreshOutcome,
  TotpCipher,
} from '../../src/operator-auth/domain/ports';
import type {
  IssuedRefresh,
  MfaFactorRecord,
  OperatorCredential,
  OperatorIdentity,
} from '../../src/operator-auth/domain/types';

export interface SeedOperator {
  sub: string;
  email: string;
  role: string;
  active?: boolean;
  mfa?: boolean;
  passwordHash?: string;
}

export class InMemoryOperatorRepository implements OperatorRepository {
  constructor(private readonly operators: SeedOperator[]) {}

  async findSubByEmail(email: string): Promise<string | undefined> {
    return this.operators.find((item) => item.email === email)?.sub;
  }

  async findCredentialBySub(sub: string): Promise<OperatorCredential | undefined> {
    const found = this.operators.find((item) => item.sub === sub);
    if (!found) return undefined;
    return {
      sub: found.sub,
      role: found.role,
      active: found.active ?? true,
      passwordHash: found.passwordHash ?? 'scrypt$ln=17,r=8,p=1$aa$bb',
    };
  }

  async findIdentityBySub(sub: string): Promise<OperatorIdentity | undefined> {
    const found = this.operators.find((item) => item.sub === sub);
    if (!found) return undefined;
    return { sub: found.sub, role: found.role, active: found.active ?? true };
  }
}

export class InMemoryRefreshRepository implements RefreshRepository {
  readonly families = new Map<string, { sub: string; estado: 'ativo' | 'revogado' }>();
  readonly tokens = new Map<
    string,
    { familyId: string; sub: string; jti: string; estado: 'ativo' | 'usado' | 'revogado'; expiraEm: Date }
  >();
  readonly revocations = new Map<string, string>();
  readonly mfaVerifiedFamilies = new Set<string>();
  rehashCalls: Array<{ sub: string; hash: string }> = [];

  constructor(
    private readonly identity: (sub: string) => { role: string } | undefined,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async issue(
    sub: string,
    _ttlSeconds: number,
    options?: { rehashPasswordTo?: string },
  ): Promise<IssuedRefresh> {
    const identity = this.identity(sub);
    if (!identity) throw new Error('operator-invalid-credentials');
    if (options?.rehashPasswordTo) {
      this.rehashCalls.push({ sub, hash: options.rehashPasswordTo });
    }
    const familyId = randomUUID();
    const jti = randomUUID();
    const refreshToken = `opaco-${randomUUID()}`;
    const tokenHash = hashRefreshToken(refreshToken);
    this.families.set(familyId, { sub, estado: 'ativo' });
    this.tokens.set(tokenHash, {
      familyId,
      sub,
      jti,
      estado: 'ativo',
      expiraEm: new Date(this.now().getTime() + 3_600_000),
    });
    // Login nunca nasce aal2.
    return { refreshToken, tokenHash, familyId, jti, sub, role: identity.role, mfa: false };
  }

  async rotate(tokenHash: string, _ttlSeconds: number): Promise<RotateRefreshOutcome> {
    const row = this.tokens.get(tokenHash);
    const transition = decideRefreshTransition({
      found: row !== undefined,
      estado: row?.estado,
      expired: row === undefined ? false : row.expiraEm.getTime() <= this.now().getTime(),
    });
    if (transition !== 'rotate') {
      if ((transition === 'reuse' || transition === 'family-revoked') && row) {
        this.revokeFamily(row.familyId);
      }
      return { kind: 'failed', reason: transition };
    }
    if (!row) return { kind: 'failed', reason: 'invalid' };
    row.estado = 'usado';
    const identity = this.identity(row.sub);
    if (!identity) return { kind: 'failed', reason: 'invalid' };
    const refreshToken = `opaco-${randomUUID()}`;
    const jti = randomUUID();
    this.tokens.set(hashRefreshToken(refreshToken), {
      familyId: row.familyId,
      sub: row.sub,
      jti,
      estado: 'ativo',
      expiraEm: new Date(this.now().getTime() + 3_600_000),
    });
    return {
      kind: 'issued',
      issued: {
        refreshToken,
        tokenHash: hashRefreshToken(refreshToken),
        familyId: row.familyId,
        jti,
        sub: row.sub,
        role: identity.role,
        mfa: this.mfaVerifiedFamilies.has(row.familyId),
      },
    };
  }

  async revokeFamilyByToken(tokenHash: string, sub: string): Promise<boolean> {
    const row = this.tokens.get(tokenHash);
    if (!row || row.sub !== sub) return false;
    this.revokeFamily(row.familyId);
    return true;
  }

  async revokeJti(sub: string, jti: string, _motivo: string): Promise<void> {
    this.revocations.set(jti, sub);
  }

  async markMfaVerified(sub: string, accessJti: string): Promise<boolean> {
    const token = [...this.tokens.values()].find(
      (item) => item.jti === accessJti && item.sub === sub,
    );
    if (!token) return false;
    this.mfaVerifiedFamilies.add(token.familyId);
    return true;
  }

  async isMfaVerified(sub: string, accessJti: string | undefined): Promise<boolean> {
    if (!accessJti) return false;
    const token = [...this.tokens.values()].find(
      (item) => item.jti === accessJti && item.sub === sub,
    );
    return token !== undefined && this.mfaVerifiedFamilies.has(token.familyId);
  }

  revokeFamily(familyId: string): void {
    const family = this.families.get(familyId);
    if (family) family.estado = 'revogado';
    for (const token of this.tokens.values()) {
      if (token.familyId === familyId) token.estado = 'revogado';
    }
  }

  activeTokensOf(sub: string): number {
    return [...this.tokens.values()].filter(
      (token) => token.sub === sub && token.estado === 'ativo',
    ).length;
  }
}

export class InMemoryMfaRepository implements MfaRepository {
  readonly factors: MfaFactorRecord[] = [];
  readonly challenges = new Map<string, { sub: string; factorId: string; consumed: boolean }>();

  async listFactors(sub: string): Promise<MfaFactorRecord[]> {
    return this.factors.filter((factor) => factor.sub === sub);
  }

  async findFactor(sub: string, factorId: string): Promise<MfaFactorRecord | undefined> {
    return this.factors.find((factor) => factor.sub === sub && factor.factorId === factorId);
  }

  async insertFactor(record: MfaFactorRecord): Promise<void> {
    this.factors.push({ ...record });
  }

  async claimStep(sub: string, factorId: string, step: number): Promise<boolean> {
    const factor = await this.findFactor(sub, factorId);
    if (!factor) return false;
    if (factor.lastUsedStep !== null && factor.lastUsedStep >= step) return false;
    const index = this.factors.indexOf(factor);
    this.factors[index] = { ...factor, lastUsedStep: step };
    return true;
  }

  async markVerified(sub: string, factorId: string): Promise<void> {
    const factor = await this.findFactor(sub, factorId);
    if (!factor) return;
    const index = this.factors.indexOf(factor);
    this.factors[index] = { ...factor, verifiedAt: new Date() };
  }

  async deleteUnverified(sub: string, factorId: string): Promise<boolean> {
    const index = this.factors.findIndex(
      (factor) => factor.sub === sub && factor.factorId === factorId && factor.verifiedAt === null,
    );
    if (index < 0) return false;
    this.factors.splice(index, 1);
    return true;
  }

  async createChallenge(sub: string, factorId: string, _ttlSeconds: number): Promise<string> {
    const id = randomUUID();
    this.challenges.set(id, { sub, factorId, consumed: false });
    return id;
  }

  async consumeChallenge(sub: string, factorId: string, challengeId: string): Promise<boolean> {
    const challenge = this.challenges.get(challengeId);
    if (!challenge || challenge.consumed) return false;
    if (challenge.sub !== sub || challenge.factorId !== factorId) return false;
    challenge.consumed = true;
    return true;
  }
}

export class FakePasswordVerifier implements PasswordVerifier {
  dummyCalls = 0;
  constructor(
    private readonly options: { valid: boolean; needsRehash?: boolean },
  ) {}

  classify(stored: string): 'scrypt' | 'bcrypt' | 'unknown' {
    if (stored.startsWith('scrypt$')) return 'scrypt';
    if (stored.startsWith('$2')) return 'bcrypt';
    return 'unknown';
  }

  async verify(): Promise<boolean> {
    return this.options.valid;
  }

  needsRehash(stored: string): boolean {
    return this.options.needsRehash ?? this.classify(stored) !== 'scrypt';
  }

  async hashForMigration(): Promise<string> {
    return 'scrypt$ln=17,r=8,p=1$migrado$migrado';
  }

  async verifyDummy(): Promise<void> {
    this.dummyCalls += 1;
  }
}

/** Cifra reversível de teste; o adapter AES-GCM real tem spec próprio. */
export class FakeTotpCipher implements TotpCipher {
  encrypt(secret: string) {
    return {
      secretCiphertext: Buffer.from(secret),
      iv: Buffer.from('iv'),
      tag: Buffer.from('tag'),
      keyId: 'k1',
    };
  }

  decrypt(record: { secretCiphertext: Buffer }): string {
    return record.secretCiphertext.toString();
  }
}

export class FixedClock implements Clock {
  constructor(private current: Date) {}
  now(): Date {
    return this.current;
  }
  set(date: Date): void {
    this.current = date;
  }
}

export const TEST_TTL: AuthTtlConfig = {
  refreshTtlSeconds: 3600,
  mfaChallengeTtlSeconds: 300,
};
