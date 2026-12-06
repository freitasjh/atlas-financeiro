import {
  BadRequestException,
  Catch,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';

export type AuthFlowErrorCode =
  | 'invalid-field'
  | 'invite-unavailable'
  | 'intent-invalid'
  | 'intent-expired'
  | 'intent-used'
  | 'password-invalid'
  | 'rate-limited';

type HttpStatus = 400 | 401 | 410 | 429;

/** Erro nomeado sem PII: nem e-mail, sub, senha ou token entram na mensagem. */
export class AuthFlowError extends Error {
  constructor(
    readonly code: AuthFlowErrorCode,
    readonly status: HttpStatus,
    readonly field?: string,
  ) {
    super(code);
    this.name = 'AuthFlowError';
  }
}

type FlowResponse = {
  status(code: number): { json(body: unknown): unknown; setHeader?(name: string, value: string): unknown };
  setHeader(name: string, value: string): unknown;
};

function envelope(code: AuthFlowErrorCode, field?: string): Record<string, string> {
  return field === undefined
    ? { version: 'v1', error: code }
    : { version: 'v1', error: code, field };
}

/** Nome do campo vem do issue path do Zod; nunca do valor recebido. */
export function fieldOf(messages: string[]): string {
  const text = messages.join(' ');
  const key = /Unrecognized key: "([^"]+)"/.exec(text);
  if (key) return key[1];
  const path = /^([A-Za-z_][\w-]*)/.exec(text);
  return path?.[1] ?? 'body';
}

@Catch(AuthFlowError)
export class AuthFlowErrorFilter implements ExceptionFilter {
  catch(exception: AuthFlowError, host: ArgumentsHost): void {
    host.switchToHttp().getResponse<FlowResponse>()
      .status(exception.status)
      .json(envelope(exception.code, exception.field));
  }
}

@Catch(BadRequestException)
export class AuthFlowFieldErrorFilter implements ExceptionFilter {
  catch(exception: Error, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<FlowResponse>();
    const raw = (exception as Error & { getResponse?: () => { message?: unknown } }).getResponse?.()
      ?.message;
    const messages = Array.isArray(raw)
      ? raw.map((item) => String(item))
      : [String(raw ?? 'campo inválido')];
    response.status(400).json(envelope('invalid-field', fieldOf(messages)));
  }
}

export class AuthFlowThrottledException extends Error {
  readonly status = 429 as const;
  constructor(readonly retryAfterSeconds: number) {
    super('rate-limited');
    this.name = 'AuthFlowThrottledException';
  }
}

@Catch(AuthFlowThrottledException)
export class AuthFlowThrottleFilter implements ExceptionFilter {
  catch(exception: AuthFlowThrottledException, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<FlowResponse>();
    response.setHeader('Retry-After', String(exception.retryAfterSeconds));
    response.status(429).json(envelope('rate-limited', 'email'));
  }
}
