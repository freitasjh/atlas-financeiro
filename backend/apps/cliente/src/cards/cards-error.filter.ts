import {
  BadRequestException,
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';

/**
 * 400 no envelope `fieldErrorEnvelopeSchema`: `field` usa a mesma extração de
 * categories/transactions; `message` é FIXO. A mensagem crua do Zod nunca é
 * devolvida — ela pode conter o valor enviado pelo cliente.
 */
const SAFE_MESSAGE = 'campo inválido';

function fieldOf(messages: string[]): string {
  const text = messages.join(' ');
  const path = /^([A-Za-z_][\w.-]*):/.exec(text);
  if (path) return path[1];
  const key = /Unrecognized keys?: "([^"]+)"/.exec(text);
  return key?.[1] ?? 'body';
}

@Catch(BadRequestException)
export class CardsFieldErrorFilter implements ExceptionFilter {
  catch(exception: BadRequestException, host: ArgumentsHost): void {
    const raw = (exception.getResponse() as { message?: unknown }).message;
    const messages = Array.isArray(raw)
      ? raw.map((item) => String(item))
      : [String(raw ?? 'Requisição inválida')];
    host
      .switchToHttp()
      .getResponse<{ status(code: number): { json(body: unknown): unknown } }>()
      .status(400)
      .json({ version: 'v1', field: fieldOf(messages), message: SAFE_MESSAGE });
  }
}
