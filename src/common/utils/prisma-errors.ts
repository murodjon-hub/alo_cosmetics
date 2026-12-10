import { Prisma } from '@prisma/client';
import { DomainError } from '../errors/domain-error';

export function isUniqueViolation(e: unknown, field?: string): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') return false;
  if (!field) return true;
  const target = (e.meta as { target?: unknown } | undefined)?.target;
  return Array.isArray(target) ? target.includes(field) : String(target ?? '').includes(field);
}

/** Map well-known Prisma errors to domain errors; return anything else unchanged. */
export function mapPrismaError(e: unknown): unknown {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === 'P2002') return new DomainError('DUPLICATE');
    if (e.code === 'P2025' || e.code === 'P2003') return new DomainError('NOT_FOUND');
  }
  return e;
}
