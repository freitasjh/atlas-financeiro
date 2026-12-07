import { SetMetadata } from '@nestjs/common';

export const ALLOW_MFA_PENDING_KEY = 'allow_mfa_pending';

/**
 * Rotas de bootstrap (sessão e MFA) que um operador em aal1 precisa alcançar.
 * Não afrouxa revogação nem papel: só a exigência do segundo fator.
 */
export const AllowMfaPending = () => SetMetadata(ALLOW_MFA_PENDING_KEY, true);
