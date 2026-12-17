# QA — frontend-supabase-removal-nest (AF-13, `adr/frontend-supabase-removal-nest/01-supabase-borda`)

Executor: qa-engineer. Data: 2026-12-16. HEAD: `9a08c494f758472e029e3f5b3dc33dca62718409`.
Rótulo: **prova local E1** (chrome-devtools/dev), não E2.

## 1. Comandos (exit codes observados)

| Comando | Exit | Resultado |
|---|:--:|---|
| `cd backend && npm run test:run` | 0 | 1115 passed, 2 skipped (1×, isolado) |
| `cd backend && npm run test:gate` | 0 | 33/33 |
| `cd backend && npm run typecheck` | 0 | limpo |
| `cd backend && npm run build` | 0 | cliente + control-plane |
| `npm run test:run` (raiz) | 0 | 1987/1987 |
| `npm run typecheck` (raiz) | 0 | limpo |
| `npm run check:internal` (raiz) | 0 | G-01..G-10 OK (644 arquivos) |

As 2 primeiras rodadas do backend falharam **1 teste** (`auth-session-invariants.spec.ts:88`) porque o working tree tinha 2 arquivos `.spec/` modificados e o teste lê `git diff --name-only HEAD`. Stash temporário apenas desses docs reproduziu o estado limpo do reviewer (exit 0, 1115/2); o stash foi restaurado imediatamente depois — nenhum código foi alterado.

## 2. Topologia (evidência)

`.env.local`: `CLIENTE_DATABASE_URL=postgresql://cliente:***@127.0.0.1:55432/cliente` — host `127.0.0.1`, porta **55432**, usuário `cliente`, database `cliente`; confirmado por `psql -h 127.0.0.1 -p 55432 -U cliente -d cliente`. DDL 017 aplicada (`cliente.rules` existe com a regra `MERCADO` do dono demo). Backend cliente `:3001`, frontend Vite `:5173`. Nenhuma instância Supabase local foi iniciada nesta fatia.

## 3. Smoke na tela

| Passo | Medição |
|---|---|
| Login demo | `demo@atlasfinanceiro.com` ⇒ dashboard `/#/`, papel `user`, **sem redirect** `/internal` |
| Regra OFX | Upload de `harness/fr-qa13-fixture.ofx` com `MEMO=MERCADO QA13 REGRA` em `/contas/importar` ⇒ `GET /rules` **200** envelope v1; linha de revisão auto-categorizada "Mercado Smoke" |
| Import | "1 novos · 0 duplicados"; confirmação 200; saldo da conta via API **326060 → 202660** centavos |
| Saldo na UI | `/contas?conta=3332a474…` mostra **R$ 2.026,60**, idêntico ao saldo do servidor; **0** `PATCH/POST/DELETE /accounts` na rede (recalc client-side removido) |
| Health | `GET /health` público ⇒ 200 `{status:'ok',db:'up',context:'cliente'}`; Navbar não está montada nas rotas (Q-08), então o badge não foi observado na UI — apenas o endpoint e a unidade |
| 2º dono | `admin@atlas.test` ⇒ fica em `/#/`; contas distintas e `rules=[]` — não vê a regra MERCADO nem a conta "OFX QA4 1000" do demo |

Página limpa: **0 401**, console **0 ERROR/WARN** (1 issue do Chrome sobre campo sem id/name), 375 (`sw=375`) e 1280 (`sw=1280`) sem overflow. Screenshots: `harness/fr-qa13-01-rule-matched-1280.png`, `...-02-balance-1280.png`, `...-03-dashboard-375.png`, `...-04-dashboard-1280.png`.

## 4. Greps / fronteira

- `grep -rn "@/lib/supabase" frontend/src` ⇒ 0; `ls frontend/src/lib/supabase*.ts` ⇒ nenhum arquivo; `@supabase/supabase-js` ⇒ 0 em `package.json`, `package-lock.json` e imports.
- `types/supabase.ts` sobrevive com os 5 importadores declarados (budget.adapter, accounts.service, category.adapter + spec, credit-card.ts) — fatia própria Q-03.
- 0 `auth.uid()` no módulo `rules`; migrations legadas `001..016` com diff vazio; regra lida por `Principal.sub` via `GET /rules`.

## 5. Estado declarado

Backfill RF-09 e FK para `cliente.categories` bloqueados por Q-02; Q-01 (nenhum `super_admin` semeado no DB local — há só `user` e `admin`) ⇒ redirect só coberto por unidade; Q-03 tipos Database em fatia própria; Q-04 topologia por env (declarada acima); Q-08 Navbar/Footer órfãs; RLS de `rules` sob C2 **não medida** (dívida); golden **D-06 BLOQUEADO**; **E2 aberto**; nenhuma afirmação de isolamento em produção.

## 6. Achados

| Sev | Arquivo:linha | Achado |
|---|---|---|
| BAIXA | `auth-session-invariants.spec.ts:88` | Suíte backend falha se `.spec/` estiver modificado no working tree; artefato de estado do repo, não código. Reviewer tinha 2 rodadas verdes; reproduzi com stash temporário e restaurei. |
| BAIXA | `Navbar.tsx:14-18` | Componente órfão (Q-08): `/health` responde 200, mas badge não aparece em rota alguma; cobertura só unitária. |
| BAIXA | `SPEC.md` §13 / Q-01 | `super_admin` sem semente local ⇒ redirect `/internal` não exercitado no browser; só unidade. |
| BAIXA | `SPEC.md` §5/§13 | RLS de `rules` sob C2 não medida, backfill/FK travados (Q-02), D-06 BLOQUEADO, E2 aberto. |

## 7. Veredito

**READY_FOR_P5**. Regras via `GET /rules`, auto-categorização no OFX, saldo unicamente do servidor, separação entre donos e poda do cliente Supabase foram medidos; gates verdes. Pendências são BAIXAS/declaradas. Não corrigi código.
