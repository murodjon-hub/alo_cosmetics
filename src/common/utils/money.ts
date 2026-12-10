import { CurrencyConfig } from '../../config/app-config.service';

const SYMBOLS: Record<string, string> = { KRW: '₩', USD: '$', EUR: '€', UZS: "so'm", RUB: '₽' };

/** Format an amount stored in minor units, e.g. 125000 KRW -> "125 000 ₩". */
export function formatMoney(minorUnits: number, currency: CurrencyConfig): string {
  const negative = minorUnits < 0;
  const abs = Math.abs(minorUnits);
  const factor = 10 ** currency.decimals;
  const major = Math.floor(abs / factor);
  const minor = abs % factor;
  const grouped = major.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const fraction = currency.decimals > 0 ? `.${minor.toString().padStart(currency.decimals, '0')}` : '';
  const symbol = SYMBOLS[currency.code] ?? currency.code;
  return `${negative ? '-' : ''}${grouped}${fraction} ${symbol}`;
}

/**
 * Parse an admin-entered price in major units ("125000", "125 000", "12.50") into minor units.
 * Returns null when the input is not a valid positive amount.
 */
export function parseMoney(input: string, currency: CurrencyConfig): number | null {
  const normalized = input.replace(/[\s_']/g, '').replace(',', '.');
  const pattern =
    currency.decimals > 0 ? new RegExp(`^\\d{1,12}(\\.\\d{1,${currency.decimals}})?$`) : /^\d{1,12}$/;
  if (!pattern.test(normalized)) return null;
  const [whole, frac = ''] = normalized.split('.');
  const minor = Number(whole) * 10 ** currency.decimals + Number(frac.padEnd(currency.decimals, '0') || '0');
  if (!Number.isSafeInteger(minor) || minor <= 0 || minor > 2_000_000_000) return null;
  return minor;
}
