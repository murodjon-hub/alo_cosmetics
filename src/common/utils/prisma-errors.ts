import { Prisma } from '@prisma/client';
import { DomainError } from '../errors/domain-error';

export function isUniqueViolation(e: unknown, field?: string): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') return false;
  if (!field) return true;
  const target = (e.meta as { target?: unknown } | undefined)?.target;
  return Array.isArray(target) ? target.includes(field) : String(target ?? '').includes(field);
}

/**
 * MongoDB aborts one of two transactions that touch the same document (PostgreSQL would make it
 * wait instead). Such an abort is safe to retry: nothing from the aborted transaction was written.
 */
export function isTransientTxError(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034') return true;
  const message = e instanceof Error ? e.message : '';
  return /WriteConflict|TransientTransactionError|write conflict/i.test(message);
}

/** Runs `fn`, retrying transient transaction conflicts with jittered backoff. */
export async function withTxRetry<T>(fn: () => Promise<T>, attempts = 8): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= attempts || !isTransientTxError(e)) throw e;
      const delay = Math.min(400, 15 * 2 ** attempt) * (0.5 + Math.random());
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/** Map well-known Prisma errors to domain errors; return anything else unchanged. */
export function mapPrismaError(e: unknown): unknown {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === 'P2002') return new DomainError('DUPLICATE');
    if (e.code === 'P2025' || e.code === 'P2003') return new DomainError('NOT_FOUND');
  }
  return e;
}
