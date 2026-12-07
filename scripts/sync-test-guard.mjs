// sync-test-guard.mjs — sincroniza cliente.__test_migrations após migrate-dev.sh.
// Uso: node scripts/sync-test-guard.mjs (chamado no fim do scripts/migrate-dev.sh)
// Motivo (D1): migrate-dev.sh aplica DDL via psql cru sem registrar hashes; o guard
// de teste (backend/apps/cliente/test/support/migrate.ts) reaplica a migration cujo
// hash divergiu — após reset + migrate-dev (001..007), a 004 falha (assert de 12
// colunas ponto-no-tempo, tabela já com 13 pela 007). Este script grava o hash atual
// de cada backend/migrations/*.sql para que o próximo test:run seja no-op.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
const envRaw = readFileSync(path.join(root, '.env.local'), 'utf8');
const env = {};
for (const line of envRaw.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
  if (!m) continue;
  env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const url = env.CLIENTE_DATABASE_URL;
if (!url) { console.error('CLIENTE_DATABASE_URL ausente em .env.local'); process.exit(1); }

// Fonte: backend/apps/cliente/test/support/migrate.ts :: stripOuterTransaction/hashSql.
// Regexes copiados de lá (não duplicar lógica silenciosamente — manter em sync manual).
function stripOuterTransaction(sql) {
  return sql
    .replace(/\r\n?/g, '\n')
    .replace(/^[ \t]*BEGIN[ \t]*;[ \t]*(?:--[^\n]*)?$/gim, '')
    .replace(/^[ \t]*COMMIT[ \t]*;[ \t]*(?:--[^\n]*)?$/gim, '');
}
function hashSql(sql) {
  return createHash('sha256').update(sql).digest('hex');
}

const { default: pg } = await import(path.join(root, 'backend/node_modules/pg/lib/index.js'));
const { Client } = pg;

const dir = path.join(root, 'backend/migrations');
// 012 vive no schema control_plane; o guard abaixo é do banco do cliente.
const CONTROL_PLANE_MIGRATIONS = new Set(['012_control_plane_auth.sql']);
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sql') && !CONTROL_PLANE_MIGRATIONS.has(f))
  .sort();
if (files.length === 0) { console.error(`[guard-sync] nenhuma migration em ${dir}`); process.exit(1); }

const client = new Client({ connectionString: url });
await client.connect();
await client.query(`CREATE SCHEMA IF NOT EXISTS cliente;
  CREATE TABLE IF NOT EXISTS cliente.__test_migrations (
    name text PRIMARY KEY, hash text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
  );`);
for (const file of files) {
  const raw = readFileSync(path.join(dir, file), 'utf8');
  const hash = hashSql(stripOuterTransaction(raw));
  await client.query(
    `INSERT INTO cliente.__test_migrations (name, hash, applied_at) VALUES ($1, $2, now())
     ON CONFLICT (name) DO UPDATE SET hash = EXCLUDED.hash, applied_at = now()`,
    [file, hash],
  );
  console.log(`[guard-sync] OK: ${file} ${hash.slice(0, 12)}`);
}
await client.end();
console.log('[guard-sync] concluído');
