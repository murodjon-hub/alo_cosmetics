import { createHmac, timingSafeEqual } from 'node:crypto';

export interface WebAppUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

/** Max age of a Mini App launch signature. Telegram re-signs on every launch. */
export const INIT_DATA_MAX_AGE_SEC = 24 * 60 * 60;

/**
 * Validate Telegram Mini App `initData` (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app):
 *   secret = HMAC_SHA256(key="WebAppData", message=botToken)
 *   hash   = hex(HMAC_SHA256(key=secret, message=data_check_string))
 * where data_check_string is "key=value" pairs (all fields except `hash`) sorted by key, joined by "\n".
 * Newer clients also send a `signature` field (Ed25519, for third parties); we accept the hash computed
 * either with or without it. Returns the signed user, or null if anything is wrong.
 */
export function validateInitData(
  raw: string,
  botToken: string,
  nowMs: number = Date.now(),
  maxAgeSec: number = INIT_DATA_MAX_AGE_SEC,
): WebAppUser | null {
  if (!raw || raw.length > 4096) return null;
  const params = new URLSearchParams(raw);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;

  const entries = [...params.entries()].filter(([k]) => k !== 'hash');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = Buffer.from(hash, 'hex');
  const matches = (pairs: [string, string][]) => {
    const dataCheckString = pairs
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');
    const computed = createHmac('sha256', secret).update(dataCheckString).digest();
    return computed.length === expected.length && timingSafeEqual(computed, expected);
  };
  if (!matches([...entries]) && !matches(entries.filter(([k]) => k !== 'signature'))) return null;

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0) return null;
  const ageSec = nowMs / 1000 - authDate;
  if (ageSec > maxAgeSec || ageSec < -300) return null;

  try {
    const user = JSON.parse(params.get('user') ?? 'null') as WebAppUser | null;
    if (!user || !Number.isSafeInteger(user.id) || user.id <= 0) return null;
    return user;
  } catch {
    return null;
  }
}

/** Build signed initData — used by tests and the local preview tooling. */
export function signInitData(fields: Record<string, string>, botToken: string): string {
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const dataCheckString = Object.entries(fields)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}
