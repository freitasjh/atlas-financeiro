import { appendFile, mkdir } from 'node:fs/promises';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const DELIVERY_PORT = 'DELIVERY_PORT';
export const HARNESS_LINK_FILE = 'auth-recovery-links.jsonl';

/** Nome estável para o smoke consultar o tmpdir; nenhum segredo é versionado. */
export const AUTH_FLOWS_SMOKE_DIR = 'AUTH_FLOWS_SMOKE_DIR';

let smokeDirectory: string | undefined;

/**
 * Diretório do artefato fake/dev: `os.tmpdir()` + `mkdtemp`, com override
 * nomeado por `AUTH_FLOWS_SMOKE_DIR` para o smoke do frontend saber onde ler.
 * O arquivo versionado em `harness/` guarda só o placeholder — links reais de
 * teste nunca entram em git, log ou erro.
 */
export function smokeArtifactDirectory(): string {
  const configured = process.env[AUTH_FLOWS_SMOKE_DIR];
  if (configured) {
    mkdirSync(configured, { recursive: true });
    return configured;
  }
  if (smokeDirectory === undefined) {
    smokeDirectory = mkdtempSync(path.join(tmpdir(), 'atlas-financeiro-auth-flows-'));
  }
  return smokeDirectory;
}

export interface DeliveryInput {
  /** Link RELATIVO: nenhum Host header, URL de aplicação ou DSN é inventado. */
  readonly link: string;
  readonly email: string;
}

export interface DeliveryPort {
  deliver(input: DeliveryInput): Promise<void>;
}

/**
 * Adaptador fake/dev decidido por Q-01 (2026-12-06): registra o link em
 * tmpdir para o smoke. Não é envio real de e-mail — essa dívida pertence a
 * ADR própria. Nenhum segredo, provedor, endpoint ou credencial é escrito.
 */
export class HarnessDeliveryAdapter implements DeliveryPort {
  constructor(private readonly directory: string = smokeArtifactDirectory()) {}

  static defaultTarget(): string {
    return path.join(smokeArtifactDirectory(), HARNESS_LINK_FILE);
  }

  static defaultDirectory(): string {
    return smokeArtifactDirectory();
  }

  async deliver(input: DeliveryInput): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const record = { emittedAt: new Date().toISOString(), link: input.link };
    await appendFile(path.join(this.directory, HARNESS_LINK_FILE), `${JSON.stringify(record)}\n`, 'utf8');
  }
}
