import type { ExpressAdapter } from '@nestjs/platform-express';

/** G1: 2MB só em `/ofx/import`; demais rotas mantêm o default do Express. */
export const OFX_BODY_LIMIT = '2mb';
export const DEFAULT_BODY_LIMIT = '100kb';
export const OFX_IMPORT_PATH = '/ofx/import';
export const OFX_LIMIT_ERROR = 'import-limit-exceeded';

type JsonParser = (
  request: unknown,
  response: unknown,
  next: (error?: unknown) => void,
) => void;

// `express` já vem com @nestjs/platform-express: nenhuma dependência nova.
const jsonParser: (options: { limit: string }) => JsonParser = require('express').json;

/**
 * Instalado no bootstrap e no app de teste: um parser por rota evita que o
 * limite do OFX altere as demais. Acima de 2MB em `/ofx/import`, o middleware
 * devolve o envelope v1 nomeado em vez do 413 HTML; nas outras rotas o limite
 * padrão continua respondendo 413. Outros erros seguem a cadeia normal.
 */
export function installOfxBodyLimit(adapter: ExpressAdapter): void {
  const ofxJson = jsonParser({ limit: OFX_BODY_LIMIT });
  const defaultJson = jsonParser({ limit: DEFAULT_BODY_LIMIT });

  adapter.use(
    (
      request: { originalUrl?: string; url?: string },
      response: unknown,
      next: (error?: unknown) => void,
    ) => {
      const path = request.originalUrl ?? request.url ?? '';
      if (path.startsWith(OFX_IMPORT_PATH)) {
        ofxJson(request, response, next);
        return;
      }
      defaultJson(request, response, next);
    },
  );

  adapter.use(
    (
      error: unknown,
      request: { originalUrl?: string; url?: string },
      response: { status(code: number): { json(body: unknown): void } },
      next: (error?: unknown) => void,
    ) => {
      const status =
        (error as { status?: number } | null)?.status ??
        (error as { statusCode?: number } | null)?.statusCode;
      const path = request.originalUrl ?? request.url ?? '';
      if (status === 413 && path.startsWith(OFX_IMPORT_PATH)) {
        response.status(400).json({ version: 'v1', error: OFX_LIMIT_ERROR });
        return;
      }
      next(error);
    },
  );
}
