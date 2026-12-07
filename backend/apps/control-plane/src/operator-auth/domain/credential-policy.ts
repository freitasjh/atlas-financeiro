export type StoredCredentialKind = 'scrypt' | 'bcrypt' | 'unknown';

export type CredentialTransition = 'reject' | 'accept' | 'accept-and-rehash';

/**
 * Política pura de D-02: o hash legado (bcrypt) é aceito UMA vez e regravado
 * como scrypt; hash scrypt fora dos parâmetros atuais também é regravado.
 */
export function credentialTransition(input: {
  kind: StoredCredentialKind;
  valid: boolean;
  needsRehash: boolean;
}): CredentialTransition {
  if (!input.valid) return 'reject';
  if (input.kind === 'bcrypt' || input.needsRehash) return 'accept-and-rehash';
  return 'accept';
}
