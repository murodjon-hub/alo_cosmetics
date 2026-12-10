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

/**
 * Normalize a phone number to "+<digits>". Uzbek numbers are completed automatically:
 * "90 123 45 67" and "998901234567" both become "+998901234567". Other international numbers
 * are accepted only with a leading "+" (e.g. a foreign number shared from Telegram).
 * Returns null for implausible numbers.
 */
export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^\+?[\d\s\-()]{7,24}$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) {
    if (digits.startsWith('998')) return digits.length === 12 ? `+${digits}` : null;
    return digits.length >= 7 && digits.length <= 15 ? `+${digits}` : null;
  }
  if (digits.length === 9) return `+998${digits}`; // local Uzbek number: 90 123 45 67
  if (digits.length === 12 && digits.startsWith('998')) return `+${digits}`;
  return null;
}
