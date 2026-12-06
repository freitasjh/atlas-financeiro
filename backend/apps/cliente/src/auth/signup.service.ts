import { Inject, Injectable } from '@nestjs/common';
import type { SignupRequest } from '@shared/v1';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { withClienteAppRole } from './cliente-app-role';
import { AuthFlowError } from './auth-flow-errors';
import { INVITE_RESOLVER, type InviteResolverPort } from './invite-resolver.port';
import { hashPassword } from './password-hasher';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** DVs idênticos a `private.cpf_dv_ok`/`cnpj_dv_ok` e ao form legado. */
function cpfDvOk(value: string): boolean {
  if (!/^\d{11}$/.test(value) || /^(\d)\1{10}$/.test(value)) return false;
  const sum = (length: number) =>
    [...value.slice(0, length)].reduce(
      (total, digit, index) => total + Number(digit) * (length + 1 - index),
      0,
    );
  let rest = sum(9) % 11;
  let dv = rest < 2 ? 0 : 11 - rest;
  if (dv !== Number(value[9])) return false;
  rest = sum(10) % 11;
  dv = rest < 2 ? 0 : 11 - rest;
  return dv === Number(value[10]);
}

function cnpjDvOk(value: string): boolean {
  if (!/^\d{14}$/.test(value) || /^(\d)\1{13}$/.test(value)) return false;
  const first = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const second = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const sum = (weights: number[]) =>
    weights.reduce((total, weight, index) => total + weight * Number(value[index]), 0);
  let rest = sum(first) % 11;
  let dv = rest < 2 ? 0 : 11 - rest;
  if (dv !== Number(value[12])) return false;
  rest = sum(second) % 11;
  dv = rest < 2 ? 0 : 11 - rest;
  return dv === Number(value[13]);
}

/**
 * Signup invite-only: a RPC legada é resolvida no backend; só `credenciais` é
 * escrita. 23505 (e-mail/sub repetidos) é absorvido: a resposta é sempre a
 * mesma, sem 409 e sem oráculo de existência.
 */
@Injectable()
export class SignupService {
  constructor(
    @Inject(CLIENTE_DB) private readonly db: NamedDatabase,
    @Inject(INVITE_RESOLVER) private readonly invites: InviteResolverPort,
  ) {}

  async signup(body: SignupRequest): Promise<void> {
    const validDocument = body.kind === 'pf' ? cpfDvOk(body.document) : cnpjDvOk(body.document);
    if (!validDocument) throw new AuthFlowError('invalid-field', 400, 'document');

    // Mesmo custo de scrypt com ou sem convite: sem oráculo por tempo.
    const passwordHash = await hashPassword(body.password);
    const sub = await this.invites.resolve(body.email);
    if (sub === null || !UUID.test(sub)) return;

    try {
      await withClienteAppRole(this.db.pool, sub, async (client) => {
        await client.query(
          `INSERT INTO cliente.credenciais (sub, email, password_hash, role)
           VALUES ($1, $2, $3, $4)`,
          [sub, body.email.toLowerCase(), passwordHash, 'admin'],
        );
      });
    } catch (error) {
      if ((error as { code?: string }).code !== '23505') throw error;
    }
  }
}

export { cpfDvOk, cnpjDvOk };
