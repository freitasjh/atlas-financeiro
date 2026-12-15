import { RecoveryCodeError } from '../domain/errors';
import type { RecoveryCodeRepository } from '../domain/ports';
import { isRecoveryConfirmationConfirmed } from '../domain/recovery-codes';
import type {
  RecoveryCodeSetIssued,
  RecoveryCodeStatus,
  RecoveryConsumeOutcome,
} from '../domain/types';

export class GenerateRecoveryCodesUseCase {
  constructor(private readonly codes: RecoveryCodeRepository) {}

  execute(sub: string): Promise<RecoveryCodeSetIssued> {
    return this.codes.generate(sub);
  }
}

export class ReadRecoveryCodeStatusUseCase {
  constructor(private readonly codes: RecoveryCodeRepository) {}

  execute(sub: string): Promise<RecoveryCodeStatus> {
    return this.codes.status(sub);
  }
}

export class RegenerateRecoveryCodesUseCase {
  constructor(private readonly codes: RecoveryCodeRepository) {}

  execute(sub: string, confirmation: string | undefined): Promise<RecoveryCodeSetIssued> {
    // Confirmação validada no domínio ANTES de o repositório ser chamado:
    // divergente ou ausente ⇒ 409 nomeado com 0 escrita (SPEC §5.4).
    if (!isRecoveryConfirmationConfirmed(confirmation)) {
      throw new RecoveryCodeError('mfa-recovery-confirmation-required', 409);
    }
    return this.codes.regenerate(sub);
  }
}

export class ConsumeRecoveryCodeUseCase {
  constructor(private readonly codes: RecoveryCodeRepository) {}

  execute(sub: string, accessJti: string, rawCode: string): Promise<RecoveryConsumeOutcome> {
    return this.codes.consume(sub, accessJti, rawCode);
  }
}
