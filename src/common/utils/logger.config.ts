import type { Params } from 'nestjs-pino';
import { redactSecrets, safeErrorSerializer } from './log-redact';

/**
 * Pino configuration: JSON logs in production, pretty logs in development.
 * Request bodies are never logged (Telegram updates contain personal data), secret headers
 * are redacted, and any string that looks like a bot token or DB password is scrubbed.
 */
export function buildLoggerParams(level: string, pretty: boolean): Params {
  return {
    pinoHttp: {
      level,
      transport: pretty ? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' } } : undefined,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-telegram-bot-api-secret-token"]',
          'req.body',
        ],
        censor: '[redacted]',
      },
      serializers: {
        err: safeErrorSerializer,
        req: (req: { method?: string; url?: string; id?: unknown }) => ({
          id: req.id,
          method: req.method,
          url: redactSecrets(req.url ?? ''),
        }),
        res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
      },
      hooks: {
        logMethod(args, method) {
          const scrubbed = args.map((a: unknown) => (typeof a === 'string' ? redactSecrets(a) : a));
          return method.apply(this, scrubbed as Parameters<typeof method>);
        },
      },
      autoLogging: {
        ignore: (req) => req.url === '/health',
      },
    },
  };
}
