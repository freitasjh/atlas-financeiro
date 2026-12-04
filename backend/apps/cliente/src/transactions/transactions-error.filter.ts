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
 * RF-04 — envelope `fieldErrorEnvelopeSchema` para 400 da borda
 * `transactions`, reutilizando a extração de `categories-error.filter.ts`.
 */
function fieldOf(messages: string[]): string {
  const text = messages.join(' ');
  const path = /^([A-Za-z_][\w.-]*):/.exec(text);
  if (path) return path[1];
  const key = /Unrecognized keys?: "([^"]+)"/.exec(text);
  return key?.[1] ?? 'body';
}

@Catch(BadRequestException)
export class TransactionsFieldErrorFilter implements ExceptionFilter {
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
