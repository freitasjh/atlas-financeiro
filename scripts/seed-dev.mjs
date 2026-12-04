// seed-dev.mjs — cria usuários default no Postgres dev (Nest cliente.credenciais).
// Uso: node scripts/seed-dev.mjs (após migrate-dev.sh)
import { scrypt, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
// carregar .env.local
const envPath = path.join(root, '.env.local');
const raw = readFileSync(envPath, 'utf8');
const env = {};
for (const line of raw.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
  if (!m) continue;
  env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}

const url = env.CLIENTE_DATABASE_URL;
if (!url) { console.error('CLIENTE_DATABASE_URL ausente em .env.local'); process.exit(1); }

const { default: pg } = await import(path.join(root, 'backend/node_modules/pg/lib/index.js'));
const { Client } = pg;

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = randomBytes(16);
    scrypt(password, salt, 64, { N: 1 << 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (err, key) => {
      if (err) return reject(err);
      resolve(`scrypt$ln=17,r=8,p=1$${salt.toString('hex')}$${key.toString('hex')}`);
    });
  });
}

const client = new Client({ connectionString: url });
await client.connect();

const users = [
  { email: 'admin@atlas.test', password: 'DevPassword123!', role: 'admin', mustChange: true },
  { email: 'demo@atlasfinanceiro.com', password: 'DevPassword123!', role: 'user', mustChange: false },
];

for (const u of users) {
  const existing = await client.query('SELECT sub FROM cliente.credenciais WHERE email = $1', [u.email]);
  if (existing.rows.length > 0) {
    console.log(`[seed] ${u.email} já existe — no-op`);
    continue;
  }
  const sub = (await import('node:crypto')).randomUUID();
  const hash = await hashPassword(u.password);
  await client.query(
    `INSERT INTO cliente.credenciais (sub, email, password_hash, role) VALUES ($1,$2,$3,$4)`,
    [sub, u.email, hash, u.role],
  );
  await client.query(
    `INSERT INTO cliente.mfa (sub, enrolled) VALUES ($1, false) ON CONFLICT (sub) DO NOTHING`,
    [sub],
  );
  console.log(`[seed] ${u.email} criado (role=${u.role}, must_change_password=${u.mustChange}) senha: ${u.password}`);
}

await client.end();
console.log('[seed] concluído');
