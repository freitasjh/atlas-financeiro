/**
 * Q-02: fonte única em `backend/libs/security`. Este arquivo permanece como
 * re-export para o impacto mínimo declarado (imports e testes do app cliente
 * inalterados); nenhum formato ou parâmetro é duplicado aqui.
 */
export {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  hashPassword,
  needsRehash,
  parsePasswordHash,
  passwordCodePoints,
  verifyPassword,
  type ParsedPasswordHash,
} from '@security/password-hasher';
