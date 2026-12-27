import {
  BadRequestException,
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { RULES_NOT_FOUND, RulesNotFoundError } from '../../domain/errors';

type HttpResponse = {
  status(code: number): { json(body: unknown): unknown };
};

/** Nomeia o campo recusado; nunca ecoa valor, id ou detalhe do banco. */
function fieldOf(messages: string[]): string {
  const text = messages.join(' ');
  const key = /Unrecognized keys?: "([^"]+)"/.exec(text);
  if (key) return key[1];
  const path = /^([A-Za-z_][\w.-]*):/.exec(text);
  return path?.[1] ?? 'body';
}

/**
 * RF-05 / SPEC §4 — 400 nomeia o campo; 404 é `rules-not-found` fixo sem eco
 * do `sub` recebido.
 */
@Catch(RulesNotFoundError, BadRequestException)
export class RulesErrorFilter implements ExceptionFilter {
  catch(exception: RulesNotFoundError | BadRequestException, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    if (exception instanceof RulesNotFoundError) {
      response.status(404).json({ version: 'v1', error: RULES_NOT_FOUND });
      return;
    }
    const raw = (exception.getResponse() as { message?: unknown }).message;
    const messages = Array.isArray(raw)
      ? raw.map((item) => String(item))
      : [String(raw ?? 'Requisição inválida')];
    response.status(400).json({
      version: 'v1',
      field: fieldOf(messages),
      message: messages.join(' '),
    });
  }
}
