/**
 * Business-rule violations. Services throw these; the Telegram layer translates the code
 * into an Uzbek message (see bot/i18n/errors.ts). Never include secrets/PII in params.
 */
export type DomainErrorCode =
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'OUT_OF_STOCK'
  | 'PRODUCT_UNAVAILABLE'
  | 'CART_EMPTY'
  | 'CART_LIMIT'
  | 'CART_CHANGED'
  | 'INVALID_STATUS_TRANSITION'
  | 'CONCURRENT_MODIFICATION'
  | 'RATE_LIMITED'
  | 'DUPLICATE'
  | 'IN_USE';

export class DomainError extends Error {
  constructor(
    readonly code: DomainErrorCode,
    readonly params: Record<string, string | number> = {},
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'DomainError';
  }
}

export const isDomainError = (e: unknown): e is DomainError => e instanceof DomainError;
