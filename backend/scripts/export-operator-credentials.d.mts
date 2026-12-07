export interface ExportOperatorRow {
  sub?: unknown;
  email?: unknown;
  passwordHash?: unknown;
  role?: unknown;
}

export interface ExportReport {
  total: number;
  upserted: number;
  skipped: number;
}

export function assertStagingHost(
  url: string,
  env?: Record<string, string | undefined>,
): string;

export function exportOperatorCredentials(input: {
  source: { listOperators(): Promise<ExportOperatorRow[]> };
  sink: {
    upsert(row: {
      sub: string;
      email: string;
      passwordHash: string;
      role: string;
    }): Promise<void>;
  };
}): Promise<ExportReport>;
