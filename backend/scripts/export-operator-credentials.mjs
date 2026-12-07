#!/usr/bin/env node
/**
 * export-operator-credentials.mjs — D-02 staging export.
 *
 * Lê id/email/hash dos operadores internos de um Supabase de STAGING e faz upsert
 * em control_plane.operators, preservando `sub = auth.users.id`. Nunca imprime
 * hash, e-mail, senha ou DSN; aborta sem DSN. Não lê DSN de produção: host não
 * local exige ALLOW_NONLOCAL_STAGING=1 explícito.
 *
 * Uso: SUPABASE_STAGING_DATABASE_URL=... CONTROL_PLANE_DATABASE_URL=... \
 *      node backend/scripts/export-operator-credentials.mjs
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'host.docker.internal']);

/**
 * Aceita só staging local por padrão. Devolve o host (sem porta/senha) para
 * log seguro; nunca devolve a URL.
 */
export function assertStagingHost(url, env = process.env) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('DSN de staging inválido');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DSN de staging inválido');
  }
  if (!LOCAL_HOSTS.has(parsed.hostname) && env.ALLOW_NONLOCAL_STAGING !== '1') {
    throw new Error('DSN não local recusado; produção nunca é lida');
  }
  return parsed.hostname;
}

/**
 * Núcleo testável: valida cada linha e delega o upsert ao sink.
 * O relatório devolvido não contém hash, e-mail nem sub.
 */
export async function exportOperatorCredentials({ source, sink }) {
  const rows = await source.listOperators();
  let upserted = 0;
  let skipped = 0;
  for (const row of rows) {
    const sub = typeof row?.sub === 'string' ? row.sub : '';
    const email = typeof row?.email === 'string' ? row.email.trim() : '';
    const passwordHash = typeof row?.passwordHash === 'string' ? row.passwordHash : '';
    const role = typeof row?.role === 'string' && row.role.length > 0 ? row.role : 'super_admin';
    if (!UUID.test(sub) || !email.includes('@') || passwordHash.length === 0) {
      skipped += 1;
      continue;
    }
    await sink.upsert({ sub, email, passwordHash, role });
    upserted += 1;
  }
  return { total: rows.length, upserted, skipped };
}

async function main() {
  const stagingUrl = process.env.SUPABASE_STAGING_DATABASE_URL;
  const controlPlaneUrl = process.env.CONTROL_PLANE_DATABASE_URL;
  if (!stagingUrl || !controlPlaneUrl) {
    console.error('ERRO: SUPABASE_STAGING_DATABASE_URL e CONTROL_PLANE_DATABASE_URL são obrigatórios.');
    process.exit(1);
  }
  const stagingHost = assertStagingHost(stagingUrl);
  assertStagingHost(controlPlaneUrl);

  const { Client } = await import('../node_modules/pg/lib/index.js');
  const staging = new Client({ connectionString: stagingUrl });
  const controlPlane = new Client({ connectionString: controlPlaneUrl });
  await staging.connect();
  await controlPlane.connect();
  try {
    const report = await exportOperatorCredentials({
      source: {
        async listOperators() {
          const result = await staging.query(
            `SELECT u.id AS sub, u.email, u.encrypted_password AS password_hash,
                    COALESCE(p.role, 'super_admin') AS role
             FROM auth.users u
             JOIN public.internal_operators io ON io.user_id = u.id
             LEFT JOIN public.profiles p ON p.id = u.id`,
          );
          return result.rows.map((row) => ({
            sub: row.sub,
            email: row.email,
            passwordHash: row.password_hash,
            role: row.role,
          }));
        },
      },
      sink: {
        async upsert({ sub, email, passwordHash, role }) {
          await controlPlane.query(
            `INSERT INTO control_plane.operators (sub, email, password_hash, role)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (sub) DO UPDATE
               SET email = EXCLUDED.email,
                   password_hash = EXCLUDED.password_hash,
                   role = EXCLUDED.role,
                   updated_at = now()`,
            [sub, email, passwordHash, role],
          );
        },
      },
    });
    // Contagem apenas: nunca hash, e-mail ou sub.
    console.log(
      `[export] host=${stagingHost} operadores=${report.total} migrados=${report.upserted} ignorados=${report.skipped}`,
    );
  } finally {
    await staging.end();
    await controlPlane.end();
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(`[export] falhou: ${error instanceof Error ? error.message : 'erro'}`);
    process.exit(1);
  });
}
