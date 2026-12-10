/** Escape text for Telegram HTML parse mode. Apply to every user/admin supplied value. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Truncate to a maximum length (by code points) adding an ellipsis. */
export function truncate(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length <= max ? value : `${chars.slice(0, Math.max(0, max - 1)).join('')}…`;
}

/** Escape `value` and shorten it so the ESCAPED result is at most `max` characters. */
export function escapeHtmlFit(value: string, max: number): string {
  if (max <= 0) return '';
  let limit = Math.min(Array.from(value).length, max);
  let escaped = escapeHtml(truncate(value, limit));
  while (escaped.length > max && limit > 1) {
    limit = Math.max(1, limit - Math.max(1, escaped.length - max));
    escaped = escapeHtml(truncate(value, limit));
  }
  return escaped.length > max ? '' : escaped;
}

/** Normalise free text from users: trim, collapse whitespace runs, strip control characters. */
export function cleanText(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/[ \t]+/g, ' ').trim();
}
