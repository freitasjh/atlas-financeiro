/**
 * Runtime do guard dentro da árvore interna (E8).
 *
 * Liga o store puro (`use-internal-operator`) ao control-plane: a chave de
 * sessão sai do access em memória e o veredito de `GET /auth/session`.
 * Nenhum veredito é persistido — `configureOperatorRuntime` só injeta funções.
 */

import {
  readInternalSession,
  subscribeInternalAuthState,
  verifyInternalOperator,
} from "@/internal/data/internal-client"
import type { OperatorRuntime } from "@/internal/guard/use-internal-operator"

export function createInternalOperatorRuntime(): OperatorRuntime {
  return {
    sessionKey: readInternalSession,
    verify: verifyInternalOperator,
    subscribeAuth: subscribeInternalAuthState,
  }
}
