import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthProviderError, AuthUserNotFoundError, inviteFailed } from '../../domain/errors';
import type { AdminAuthPort } from '../../domain/ports';

/**
 * Único ponto que lê o segredo do provedor de Auth: somente de env no
 * servidor, somente aqui. Superfície equivalente à borda legada
 * (`POST /auth/v1/invite` para convidar por e-mail sem senha;
 * `DELETE /auth/v1/admin/users/:id` para excluir), provada no spike S-I2
 * contra o Auth real local. Nenhum valor é fixado nem logado; falha de
 * config fecha a porta (500 nomeado, 0 convite parcial).
 */
@Injectable()
export class SupabaseAuthAdapter implements AdminAuthPort {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  private env(): { base: string; key: string } {
    const base = this.config.get<string>('SUPABASE_URL')?.replace(/\/+$/, '');
    const key = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !key) throw inviteFailed();
    return { base, key };
  }

  async inviteUserByEmail(email: string): Promise<string> {
    const { base, key } = this.env();
    let response: Response;
    try {
      response = await fetch(`${base}/auth/v1/invite`, {
        method: 'POST',
        headers: {
          apikey: key,
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ email }),
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      throw new AuthProviderError();
    }
    if (!response.ok) throw new AuthProviderError();
    let value: unknown;
    try {
      value = await response.json();
    } catch {
      throw new AuthProviderError();
    }
    const id = (value as { id?: unknown } | null)?.id;
    if (typeof id !== 'string' || id.length === 0) throw new AuthProviderError();
    return id;
  }

  async deleteUser(userId: string): Promise<void> {
    const { base, key } = this.env();
    let response: Response;
    try {
      response = await fetch(`${base}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: {
          apikey: key,
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ should_soft_delete: false }),
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      throw new AuthProviderError();
    }
    if (response.ok) return;
    if (response.status === 404) throw new AuthUserNotFoundError();
    let code: unknown;
    try {
      code = ((await response.json()) as { error_code?: unknown } | null)?.error_code;
    } catch {
      code = undefined;
    }
    if (code === 'user_not_found') throw new AuthUserNotFoundError();
    throw new AuthProviderError();
  }
}
