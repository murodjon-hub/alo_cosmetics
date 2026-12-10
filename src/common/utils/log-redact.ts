/**
 * Scrub secrets from log output. Telegram API URLs embed the bot token
 * ("https://api.telegram.org/bot<token>/method"), and network errors often include the URL.
 */
const TOKEN_PATTERN = /\d{6,}:[A-Za-z0-9_-]{30,}/g;
const DB_URL_PATTERN = /(postgres(?:ql)?:\/\/[^:/\s]+:)[^@\s]+@/gi;

export function redactSecrets(value: string): string {
  return value.replace(TOKEN_PATTERN, '<redacted-token>').replace(DB_URL_PATTERN, '$1<redacted>@');
}

/** Pino error serializer that keeps type/message/stack/code but scrubs secrets. */
export function safeErrorSerializer(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) {
    // Already serialized (we serialize explicitly, then pino runs its err serializer again).
    if (err && typeof err === 'object' && 'message' in err) {
      const obj = err as Record<string, unknown>;
      return {
        ...obj,
        message: redactSecrets(String(obj.message ?? '')),
        ...(typeof obj.stack === 'string' ? { stack: redactSecrets(obj.stack) } : {}),
      };
    }
    return { message: redactSecrets(String(err)) };
  }
  const e = err as Error & { code?: unknown; description?: unknown };
  return {
    type: e.name,
    message: redactSecrets(e.message ?? ''),
    stack: e.stack ? redactSecrets(e.stack) : undefined,
    code: e.code,
    ...(typeof e.description === 'string' ? { description: redactSecrets(e.description) } : {}),
  };
}
