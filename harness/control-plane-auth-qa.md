# QA re-check — control-plane-auth-nest (AF-8, `adr/control-plane-auth-nest/01-auth-borda`)

Executor: qa-engineer. Data: 2026-12-06/07. gitSha: `e6e2adb863357336990e0a95951781bbb247846c`.
Objetivo: fechar o achado **MÉDIO de CORS** sem o proxy do harness. Veredito anterior **READY_FOR_P5** mantido.

## 1. Comandos (exit codes observados neste re-check)

| Comando | Exit | Resultado |
|---|:--:|---|
| `cd backend && npm run test:run` | 0 | 933 passed, 2 skipped (1×, isolado) |
| `cd backend && npm run test:gate` | 0 | 33/33; G1 307, 0 segredos |
| `cd backend && npm run typecheck` | 0 | limpo |
| `cd backend && npm run build` | 0 | cliente + control-plane |
| `npm run test:run` (raiz) | 0 | 1917/1917 |
| `npm run typecheck` (raiz) | 0 | limpo |
| `npm run check:internal` (raiz) | 0 | G-01..G-10 OK (643 arquivos) |

## 2. Ambiente sem proxy

Frontend Vite em `:5173` com `vite.config.ts` padrão, `VITE_CONTROL_PLANE_URL=http://localhost:3002`; control-plane em `:3002` com `enableCors(corsOptions())`. O arquivo `harness/qa-cp8-vite.config.ts` (proxy usado no smoke anterior) **não foi utilizado** e foi removido ao final. Operador descartável `qa8cors@atlas.test` criado e removido.

## 3. CORS medido

| Verificação | Resultado |
|---|---|
| Preflight `OPTIONS /auth/login` com `Origin: http://localhost:5173` | 204; `access-control-allow-origin: http://localhost:5173`; `access-control-allow-credentials: true`; `Access-Control-Allow-Headers: content-type` |
| `POST /auth/login` | 200 com os mesmos ACAO exato e ACAC true |
| `GET /auth/session` (200/304) | ACAO/ACAC presentes |
| `POST /auth/refresh` 401 após logout | ACAO/ACAC presentes mesmo no erro |
| Console | **0** mensagem "blocked by CORS policy" / "Failed to fetch"; 0 ERROR/WARN em página limpa |
| Cookies | Nenhum cookie de sessão por design (`access`/`refresh` só em memória, `internal-http` usa `credentials:'omit'`); `credentials:true` no CORS não gerou bloqueio nem `Set-Cookie` inesperado |
| Produção | `corsOrigins()` usa **somente** `CONTROL_PLANE_CORS_ORIGINS` (CSV) quando `NODE_ENV=production` e filtra `*`; dev usa allowlist explícita `localhost:5173`/`127.0.0.1:5173` |

Em JS, `response.headers.get('access-control-allow-origin')` retorna `null` (header não CORS-safelisted); o valor foi lido no painel Network, que é a fonte autoritativa aqui.

## 4. Fluxo de auth repetido sem proxy

- Login ⇒ `/auth/login` 200; `/auth/session` 200 ⇒ `{id,role:'super_admin',mfa:false,aal:'aal1'}`.
- Desafio TOP ⇒ `verify` 200 → `refresh` 200 → `/auth/session` 200 ⇒ `{mfa:true,aal:'aal2'}`; badge "aal2" na shell.
- Logout ⇒ `/auth/logout` 200; refresh manual com o refresh antigo ⇒ 401 `{"version":"v1","error":"operator-refresh-family-revoked"}` (com ACAO/ACAC).
- Página limpa: **0 401/403/500**; console 0 ERROR/WARN; 375 (`sw=375`) e 1280 (`sw=1280`) sem overflow.

Screenshots novas: `harness/cp-cors-01-aal2-375.png`, `harness/cp-cors-02-aal2-1280.png`. anteriores mantidas: `harness/cp-qa8-*.png` (4).

## 5. Estado inalterado

Golden D-07 **BLOQUEADO** sem baseline; E2 aberto; TTLs 3600/300 provisórios; bcrypt depende de pgcrypto (ops); 2 skips RLS pré-existentes; recuperação de senha permanece no Supabase (RF-11) com re-login. Nenhuma afirmação de isolamento em produção.

## 6. Veredito

**READY_FOR_P5 — mantido**. Achado MÉDIO de CORS fechado e medido diretamente no browser sem proxy. Não corrigi código; operador removido e portas encerradas por PID.
