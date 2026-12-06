import { Inject, Injectable } from '@nestjs/common';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { AuthFlowError } from './auth-flow-errors';
import { withClienteAppRole } from './cliente-app-role';
import { hashPassword, verifyPassword } from './password-hasher';
import { revokeAllFamiliesForSub } from './refresh-service';

/** Troca autenticada: dono de `Principal.sub`; senha atual re-verificada no backend. */
@Injectable()
export class PasswordChangeService {
  constructor(@Inject(CLIENTE_DB) private readonly db: NamedDatabase) {}

  async change(sub: string, currentPassword: string, password: string): Promise<void> {
    await withClienteAppRole(this.db.pool, sub, async (client) => {
      const found = await client.query(
        'SELECT password_hash FROM cliente.credenciais WHERE sub = $1',
        [sub],
      );
      const stored = found.rows[0] as { password_hash: string } | undefined;
      if (stored === undefined) throw new AuthFlowError('password-invalid', 401);
      let valid = false;
      try {
        valid = await verifyPassword(currentPassword, stored.password_hash);
      } catch {
        valid = false; // hash corrompido não é credencial válida.
      }
      if (!valid) throw new AuthFlowError('password-invalid', 401);

      const passwordHash = await hashPassword(password);
      await client.query('UPDATE cliente.credenciais SET password_hash = $1 WHERE sub = $2', [
        passwordHash,
        sub,
      ]);
      await revokeAllFamiliesForSub(client);
    });
  }
}
