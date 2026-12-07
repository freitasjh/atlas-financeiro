/**
 * Derivação única de `aal` a partir da autoridade `mfa` (Q-01). Pura e sem
 * framework; compartilhada pela borda (emissão/verificação) e pelo domínio.
 */
export type Aal = 'aal1' | 'aal2';

export function deriveAal(mfa: boolean): Aal {
  return mfa ? 'aal2' : 'aal1';
}
