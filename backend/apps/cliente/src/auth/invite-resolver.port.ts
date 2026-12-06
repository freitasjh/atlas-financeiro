import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export const INVITE_RESOLVER = 'INVITE_RESOLVER';

export interface InviteResolverPort {
  /** Devolve o UUID do convidado ou null; nunca lança PII na falha. */
  resolve(email: string): Promise<string | null>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RPC = 'admin_resolve_invited_user';

/**
 * RPC legada `public.admin_resolve_invited_user` (supabase/migrations/0080:10,77),
 * chamada no BACKEND sob `service_role` — zero chamadas de Auth do Supabase no
 * cliente. URL e
 * chave vêm do ambiente; nenhum valor é fixado aqui. Config ausente fecha a
 * porta (null) em vez de inventar origem de convite.
 *
 * Fonte: Supabase Data REST API (`/rest/v1/` + apikey/Authorization Bearer,
 * https://supabase.com/docs/guides/api) e API keys (secret key ⇒ service_role,
 * https://supabase.com/docs/guides/getting-started/api-keys), consultado 2026-12-06.
 */
@Injectable()
export class SupabaseInviteResolver implements InviteResolverPort {
  constructor(private readonly config: ConfigService) {}

  async resolve(email: string): Promise<string | null> {
    const base = this.config.get<string>('SUPABASE_URL')?.replace(/\/+$/, '');
    const key = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !key) return null;
    try {
      const response = await fetch(`${base}/rest/v1/rpc/${RPC}`, {
        method: 'POST',
        headers: {
          apikey: key,
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ p_email: email }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) return null;
      const value: unknown = await response.json();
      return typeof value === 'string' && UUID.test(value) ? value : null;
    } catch {
      return null;
    }
  }
}
