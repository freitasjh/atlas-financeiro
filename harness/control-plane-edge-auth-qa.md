# QA — control-plane-edge-auth-nest (AF-11, `adr/control-plane-edge-auth-nest/01-edge-auth-borda`)

Executor: qa-engineer. Data: 2026-12-15. gitSha: `c1e6473307b07b4d35d936b216c8e602baa5f3d8`.
Rótulo: **prova local E1** (chrome-devtools/dev), não E2. Q-05 (security) corre em paralelo, outro agente.

## 1. Comandos (exit codes observados)

| Comando | Exit | Resultado |
|---|:--:|---|
| `cd backend && npm run test:run` | 0 | 1047 passed, 2 skipped (1×, isolado) |
| `cd backend && npm run test:gate` | 0 | 33/33 |
| `cd backend && npm run typecheck` | 0 | limpo |
| `cd backend && npm run build` | 0 | cliente + control-plane |
| `npm run test:run` (raiz) | 0 | 1958/1958 |
| `npm run typecheck` (raiz) | 0 | limpo |
| `npm run check:internal` (raiz) | 0 | G-01..G-10 OK (644 arquivos) |

## 2. Topologia

Control-plane `:3002` apontado ao PG local `:55322` (catálogo `public.*` e `control_plane.*`; DDL 015 aplicada, grants/policies presentes). Frontend Vite `:5173` com `VITE_CONTROL_PLANE_URL=http://localhost:3002`. Operadores descartáveis `qa11.super@atlas.test` (`super_admin`, MFA enroll), `qa11.inactive@atlas.test` (`active=false`) e `qa11.plain@atlas.test` (`user`) — removidos ao final.

## 3. Ciclo dos códigos de recuperação

| Passo | Medição |
|---|---|
| Enroll/gerar | 10 códigos exibidos **uma única vez** no diálogo "Salve seus códigos de recuperação"; `POST /auth/mfa/recovery-codes/generate` 200 |
| Status | `GET /auth/mfa/recovery-codes/status` 200 ⇒ `10 de 10 códigos restantes`, 10 linhas "Disponível" |
| Regenerate | Confirmação `REVOGAR_CODIGOS_ATUAIS`; nova lista de 10 exibida uma vez; set antigo revogado |
| Código antigo | `POST /auth/mfa/recovery-codes/consume` ⇒ 200 `{ok:false,error:'mfa-recovery-code-invalid',attempts_remaining:4}` |
| Código novo | 200 `{ok:true,remaining:9}`; access antes e depois com **`aal2`** — sem re-login e sem descartar sessão |
| Status pós | 200 ⇒ **9 de 10**, "Código 02 (Usado)" na tela |
| Código já usado em aal1 | Após logout/login, fallback "Usar código de recuperação" ⇒ 200 inválido, "Tentativas restantes: 5", sem acesso ao painel |

Screenshots: `harness/ea-qa11-01-status-9of10-1280.png`, `...-02-used-code-denied-1280.png`, `...-03-home-clean-375.png`, `...-04-home-clean-1280.png`.

## 4. Negações e página limpa

- Operador `inactive`: login ⇒ **401** `operator-invalid-credentials` (caminho de use case/credencial); F-01 registra 403 `denied` via guard em `/auth/session` — esse caminho com token válido não foi exercitado no smoke, declarado.
- Operador `user` (sem papel): login 200, sessão `aal1`, redirect `/internal/acesso-negado` — nenhum dado do super_admin.
- Página limpa (super_admin aal2): **0 401/403/500**, console **0 ERROR/WARN**, 375 (`sw=375`) e 1280 (`sw=1280`) sem overflow. Probes negativos acima declarados à parte.

## 5. Segurança/fronteira

- 0 `.rpc(`, `functions/v1` ou `supabase` em produção internal; `verify-operator.service.ts` e `mfa-recovery-supabase.ts` ausentes; único consume é o HTTP v1.
- 0 `auth.uid()` no módulo; `domain/` puro; migrations legadas com diff vazio.
- Banco guarda **só sha256 do código normalizado**: o hash do código consumido confere com `sha256(normalizado)` e tem `used_at` preenchido; nenhum plaintext em coluna ou no log do control-plane. Plaintext apareceu apenas no 200 de exibição única.
- Golden **D-06 BLOQUEADO** sem baseline; **E2 aberto** com topologia/grants de produção pendentes de ops; **P-E2 não conferida** (população migrada sem `must_change_password` pendente); **F-01 registrado**; nenhuma afirmação de isolamento em produção.

## 6. Achados

| Sev | Arquivo:linha | Achado |
|---|---|---|
| BAIXA | `SPEC.md` Adendo F-01 | Medição no smoke foi 401 no login do operador inactive; o 403 `denied` via guard está documentado em F-01, mas não exercitado com token válido neste smoke. |
| BAIXA | `RESEARCH.md:310` / `SPEC.md:406` | P-E2 (população migrada sem pendência de troca de senha) segue não conferida; pré-condição de cutover fora desta fatia. |
| BAIXA | ambiente/ops | Topologia local `:55322` com DDL 015/grants; produção depende de ops (E2 aberto). |
| BAIXA | probes negativos | 401/200-outcome intencionais (inactive, sem papel, código inválido/usado) fora da página limpa. |

## 7. Veredito

**READY_FOR_P5**. Ciclo completo dos recovery codes no browser com promoção aal2 sem re-login, dedup/contador/hashes corretos, negações fail-closed e gates verdes. Pendências são BAIXAS/declaradas (security Q-05 revisa em paralelo). Não corrigi código.
