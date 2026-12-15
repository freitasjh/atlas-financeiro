export interface RecoveryCodeSetIssued {
  readonly setId: string;
  readonly codes: readonly string[];
}

export interface RecoveryCodeStatusEntry {
  readonly id: string;
  readonly usedAt: string | null;
}

export interface RecoveryCodeStatus {
  readonly total: 10;
  readonly remaining: number;
  readonly low: boolean;
  readonly codes: readonly RecoveryCodeStatusEntry[];
}

export type RecoveryConsumeOutcome =
  | { readonly ok: true; readonly remaining: number }
  | {
      readonly ok: false;
      readonly error:
        | 'mfa-recovery-code-invalid'
        | 'mfa-recovery-code-used'
        | 'mfa-recovery-locked'
        | 'mfa-recovery-no-active-set';
      readonly attemptsRemaining?: number;
      readonly retryAfterSeconds?: number;
    };

export interface RecoveryCodeRow {
  readonly id: string;
  readonly codeHash: string;
  readonly usedAt: Date | null;
}
