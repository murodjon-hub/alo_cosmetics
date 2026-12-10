import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DomainError } from '../errors/domain-error';

/**
 * Validate a plain object against a class-validator DTO.
 * Throws DomainError('VALIDATION', { field }) naming the first invalid property.
 */
export function validateInput<T extends object>(cls: new () => T, plain: object): T {
  const instance = plainToInstance(cls, plain);
  const errors = validateSync(instance, { whitelist: true, forbidUnknownValues: false });
  if (errors.length > 0) {
    let first = errors[0];
    while (first.children && first.children.length > 0 && !first.constraints) first = first.children[0];
    throw new DomainError('VALIDATION', { field: first.property });
  }
  return instance;
}

/** Keep a leading "+" and digits only. Returns null for implausible numbers. */
export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^\+?[\d\s\-()]{7,24}$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `${trimmed.startsWith('+') ? '+' : ''}${digits}`;
}
