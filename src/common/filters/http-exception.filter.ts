import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { DomainError, DomainErrorCode } from '../errors/domain-error';
import { safeErrorSerializer } from '../utils/log-redact';

const STATUS: Record<DomainErrorCode, number> = {
  FORBIDDEN: HttpStatus.FORBIDDEN,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  VALIDATION: HttpStatus.BAD_REQUEST,
  OUT_OF_STOCK: HttpStatus.CONFLICT,
  PRODUCT_UNAVAILABLE: HttpStatus.CONFLICT,
  CART_EMPTY: HttpStatus.CONFLICT,
  CART_LIMIT: HttpStatus.CONFLICT,
  CART_CHANGED: HttpStatus.CONFLICT,
  INVALID_STATUS_TRANSITION: HttpStatus.CONFLICT,
  CONCURRENT_MODIFICATION: HttpStatus.CONFLICT,
  RATE_LIMITED: HttpStatus.TOO_MANY_REQUESTS,
  DUPLICATE: HttpStatus.CONFLICT,
  IN_USE: HttpStatus.CONFLICT,
};

/**
 * JSON errors for the Mini App API: `{ error: CODE, params? }`. The client translates codes.
 * Internal errors are logged (secrets scrubbed) and returned as a bare `INTERNAL` code.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Api');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof DomainError) {
      res.status(STATUS[exception.code] ?? 400).json({ error: exception.code, params: exception.params });
      return;
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const code =
        typeof body === 'object' && body && 'error' in body && typeof body.error === 'string' && /^[A-Z_]+$/.test(body.error)
          ? body.error
          : status === 400
            ? 'VALIDATION'
            : status === 404
              ? 'NOT_FOUND'
              : status === 401
                ? 'UNAUTHORIZED'
                : 'HTTP_ERROR';
      res.status(status).json({ error: code });
      return;
    }
    this.logger.error({ err: safeErrorSerializer(exception) }, 'Unhandled API error');
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ error: 'INTERNAL' });
  }
}
