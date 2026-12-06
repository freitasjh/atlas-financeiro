# QA — auth-flows-nest (AF-6, `adr/auth-flows-nest/01-auth-borda`)

Executor: qa-engineer. Data: 2026-12-06. gitSha: `9caab90e722b079c646d5d30ead69be4435c514b`.
Rótulo: **prova local E1** (chrome-devtools/dev), não E2.

## 1. Comandos (exit codes observados)

| Comando | Exit | Resultado |
|---|:--:|---|
| `cd backend && npm run test:run` | 0 | 800 passed, 2 skipped (1×, isolado) |
| `cd backend && npm run test:gate` | 0 | 33/33; G1 256 arquivos, 0 cruzados/segredos |
| `cd backend && npm run typecheck` | 0 | limpo |
| `cd backend && npm run build` | 0 | cliente + control-plane |
| `bash scripts/check-landing-scope.sh` | 0 | CTA-14 copy/counts/router/segredos íntegros |
| `npm run test:run` (raiz) | 0 | 1879/1879 |
| `npm run typecheck` (raiz) | 0 | limpo |
| `npm run check:internal` (raiz) | 0 | G-01..G-10 OK (638 arquivos) |

Ambiente: Supabase local subido (`55321`/`55322`); backend reiniciado por PID com `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `AUTH_FLOWS_SMOKE_DIR=/tmp/opencode/atlas-financeiro/auth-flows-smoke`. Convites de smoke criados em `auth.users` com UUIDs próprios. Nenhum código de produção alterado.

## 2. Três fluxos na tela

| Fluxo | Medição |
|---|---|
| **Signup convite** | `POST /auth/signup` **201** para `convite.qa6b@atlas.test` (CPF 52998224725, senha 22 code points); credencial criada em `cliente.credenciais` com `sub` resolvido pela RPC `admin_resolve_invited_user` via `service_role` **no backend**; login da nova conta **200** (dashboard com o e-mail novo). |
| **Recuperação** | `POST /auth/recovery/request` **202** com envelope genérico; link lido do arquivo **fora do repo** no tmpdir; boot removeu o token da barra antes de montar a tela; `POST /auth/password/set` **200**; login com a nova senha **200**. |
| **Troca autenticada** | Senha errada ⇒ `POST /auth/password/change` **401** `{"version":"v1","error":"password-invalid"}`, sem PII; senha certa ⇒ **200** e "Senha alterada"; re-login com a nova senha **200**, senha antiga **401** (revogação da família). |

A UI não exibe o literal `password-invalid`/`import-limit` etc.: mostra mensagens i18n ("A senha atual está incorreta."). Declaro, não reivindico código nomeado visível na tela — o código nomeado foi medido no envelope da rede.

Screenshots: `harness/auth-qa6-01-signup-login-1280.png`, `...-02-recovery-login-1280.png`, `...-03-change-login-1280.png`, `...-04-dashboard-1280.png`, `...-05-dashboard-375.png`.

## 3. Token e ledger

- `harness/auth-recovery-links.jsonl` (versionado): **1 linha**, só `{"...","link":"/definir-senha?origem=recuperacao&token=<PLACEHOLDER_TOKEN>"}` — nenhum opaco real.
- Arquivo real no tmpdir: 2 linhas (placeholder inicial + 1 link emitido); lido fora do repo.
- `grep` no log do backend: **0** ocorrências de token. Envelopes 202/401 inspecionados: sem token, sem e-mail, sem senha.
- O token esteve apenas na URL de abertura do link (fragmento/search, por desenho); o boot reescreveu a URL antes da navegação e a barra final ficou sem token.

## 4. Checklists

- Página limpa: **0 401/403/500**; console **0 ERROR/WARN**; 1280 (`sw=1280`) e 375 (`sw=375`) sem overflow.
- 0 `supabase.auth`/`supabase.from` em signup/recovery/troca/ponte; 0 `auth.uid()` no módulo backend.
- `git diff` em `frontend/src/internal/**`: só `guard/password-change-reverification.spec.tsx` (spec de governança), nenhum código de produção.
- `check-landing-scope.sh`: 0 segredos versionados; CORS dev aceita `^http://localhost:\d+$` e allowlist de produção explícita (`localhost:5173`, `127.0.0.1:5173`) com `credentials:true`; cookie `pendingAuthIntent` HttpOnly, `SameSite=Lax`, `Secure` só em produção (`auth-flows.controller.ts:56-57`). O cookie contém `sub:origem:intentId` (sem token) — dívida de ADR própria para remover `sub`.

## 5. Achados

| Sev | Arquivo:linha | Achado |
|---|---|---|
| BAIXA | `frontend/src/modules/auth/service/auth-flows.http.ts:156-164` | `getPasswordIntent()` não usa `cache:'no-store'`: um 410 obtido antes da introspecção ficou em cache e, na mesma aba, persistiu depois do `POST /auth/recovery/introspect` 200, redirecionando para `/link-expirado`. Em contexto limpo com o link correto o fluxo passou. Não bloqueante, mas retry na mesma aba pode exigir nova navegação. |
| BAIXA | `frontend/src/session/session.ts:252-267` + `auth-flows.http.ts` (reason `login-required`) | Senha errada na troca gerou 2 POSTs (401 → refresh → 401) e a tela passou a exigir novo login antes da tentativa correta. Comportamento seguro, porém com atrito; erro nomeado sem PII foi preservado. |
| BAIXA | páginas de auth | Código nomeado (`password-invalid`) aparece só no envelope; UI mostra mensagem i18n. Declarado. |

## 6. Estado declarado

Golden **D-06 BLOQUEADO** sem baseline — fixture cobre só `GET /auth/check` e `POST /contracts/validate` (`auth-before.fixture.json`, `auth-before.spec.ts`). **E2 aberto**; **R-G** em `accounts.service.ts` declarado; envio real de e-mail pendente (ADR própria, Q-01); allowlist de produção ainda localhost; `sub` no cookie como dívida de ADR própria. Nenhuma afirmação de isolamento em produção.

## 7. Veredito

**READY_FOR_P5**. Três fluxos executados na tela com efeito real; segredos e limites governance OK; pendências são BAIXAS/declaradas. Não corrigi código.
