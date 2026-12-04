import {
  BadRequestException,
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';

type HttpResponse = {
  status(code: number): { json(body: unknown): unknown };
};

/**
 * RF-03 — envelope `fieldErrorEnvelopeSchema` para 400 da borda `categories`.
 * Mesma extração de `public-auth.controller.ts:47-54` (replicada para não
 * alterar comportamento de auth): chave desconhecida vira `field` nomeado.
 */
function fieldOf(messages: string[]): string {
  const text = messages.join(' ');
  const path = /^([A-Za-z_][\w.-]*):/.exec(text);
  if (path) return path[1];
  // Zod v4: 1 chave extra => `Unrecognized key: "x"`; 2+ => `Unrecognized keys:
  // "x", "y"`. Nomeia o PRIMEIRO campo e não cai no fallback `body`.
  const key = /Unrecognized keys?: "([^"]+)"/.exec(text);
  return key?.[1] ?? 'body';
}

@Catch(BadRequestException)
export class CategoryFieldErrorFilter implements ExceptionFilter {
  catch(exception: BadRequestException, host: ArgumentsHost): void {
    const raw = (exception.getResponse() as { message?: unknown }).message;
    const messages = Array.isArray(raw)
      ? raw.map((item) => String(item))
      : [String(raw ?? 'Requisição inválida')];
    host
      .switchToHttp()
      .getResponse<HttpResponse>()
      .status(400)
      .json({
        version: 'v1',
        field: fieldOf(messages),
        message: messages.join(' '),
      });
  }
}
