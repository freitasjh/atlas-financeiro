import { defineConfig } from 'drizzle-kit';

/**
 * Config real do repo (DECISAO-RF-10 §9.4 item 2).
 *
 * `generate`/`check` são offline: não há `dbCredentials` nem URL de conexão
 * neste arquivo. Os pins (`drizzle-kit 0.31.11` / `drizzle-orm 0.45.4`)
 * vêm do `backend/package.json`. Paths resolvem a partir de `backend/`,
 * onde os comandos são executados.
 *
 * A env genérica de banco é proibida: o registro é named-only
 * (RF-10 §9.4 item 3). O output fica em `node_modules/` e é ignorado
 * por `.gitignore`.
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './apps/cliente/src/accounts/accounts.schema.ts',
  out: './node_modules/.drizzle-out',
});
