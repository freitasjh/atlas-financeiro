import type {
  RecoveryCodeSetIssued,
  RecoveryCodeStatus,
  RecoveryConsumeOutcome,
} from './types';

/**
 * Port único do ciclo de vida dos códigos: o adapter PG é a única fronteira
 * externa. O ator é sempre o `sub` da sessão (nunca do payload); o consume
 * recebe o `jti` do access para promover a família na mesma transação.
 */
export interface RecoveryCodeRepository {
  generate(sub: string): Promise<RecoveryCodeSetIssued>;
  status(sub: string): Promise<RecoveryCodeStatus>;
  regenerate(sub: string): Promise<RecoveryCodeSetIssued>;
  consume(sub: string, accessJti: string, rawCode: string): Promise<RecoveryConsumeOutcome>;
}
