import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Lê SOMENTE CONTROL_PLANE_DATABASE_URL de process.env ou .env.local
 * (gitignored). Nunca imprime o valor. Sem env ⇒ ITs de banco são puladas.
 */
export function loadControlPlaneDatabaseUrl(): string | undefined {
  if (process.env.CONTROL_PLANE_DATABASE_URL) return process.env.CONTROL_PLANE_DATABASE_URL;
  for (const base of [process.cwd(), path.resolve(process.cwd(), '..')]) {
    try {
      const raw = readFileSync(path.join(base, '.env.local'), 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const match = line.match(/^\s*CONTROL_PLANE_DATABASE_URL\s*=\s*(.*?)\s*$/);
        if (match) return match[1].replace(/^['"]|['"]$/g, '');
      }
    } catch {
      // sem .env.local neste diretório: tenta o próximo
    }
  }
  return undefined;
}
