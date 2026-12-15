import {
  ConsumeRecoveryCodeUseCase,
  GenerateRecoveryCodesUseCase,
  ReadRecoveryCodeStatusUseCase,
  RegenerateRecoveryCodesUseCase,
} from '../application/recovery-codes.usecases';
import type {
  RecoveryCodeSetIssued,
  RecoveryCodeStatus,
  RecoveryConsumeOutcome,
} from '../domain/types';

/**
 * Superfície pública do subcontexto recovery-codes (aditiva): delega aos
 * casos de uso; o ator é sempre `Principal.sub` (nunca do payload).
 */
export class RecoveryCodesFacade {
  constructor(
    private readonly generateUseCase: GenerateRecoveryCodesUseCase,
    private readonly statusUseCase: ReadRecoveryCodeStatusUseCase,
    private readonly regenerateUseCase: RegenerateRecoveryCodesUseCase,
    private readonly consumeUseCase: ConsumeRecoveryCodeUseCase,
  ) {}

  generate(sub: string): Promise<RecoveryCodeSetIssued> {
    return this.generateUseCase.execute(sub);
  }

  status(sub: string): Promise<RecoveryCodeStatus> {
    return this.statusUseCase.execute(sub);
  }

  regenerate(sub: string, confirmation: string | undefined): Promise<RecoveryCodeSetIssued> {
    return this.regenerateUseCase.execute(sub, confirmation);
  }

  consume(sub: string, accessJti: string, code: string): Promise<RecoveryConsumeOutcome> {
    return this.consumeUseCase.execute(sub, accessJti, code);
  }
}
