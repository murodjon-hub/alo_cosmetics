import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { AdminPolicy } from '../common/guards/admin-policy.service';
import type { WebAppRequest } from './webapp-auth.guard';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const PROXY_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded'];

/** True only for a request made on this machine and not relayed by a tunnel / reverse proxy. */
export function isLocalDirectRequest(req: Pick<WebAppRequest, 'headers' | 'socket'>): boolean {
  if (PROXY_HEADERS.some((h) => req.headers[h] !== undefined)) return false;
  return LOOPBACK.has(req.socket?.remoteAddress ?? '');
}

/**
 * Admin API gate; runs after WebAppAuthGuard. The caller must be listed in ADMIN_TELEGRAM_IDS.
 * The development browser-preview identity (WEBAPP_DEV_USER_ID, no Telegram signature) is accepted
 * for admin calls only from this machine itself — never through a public tunnel or proxy.
 */
@Injectable()
export class WebAppAdminGuard implements CanActivate {
  constructor(private readonly policy: AdminPolicy) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<WebAppRequest>();
    const auth = req.webAppAuth;
    if (!auth || !this.policy.isAdmin(auth.actor.telegramId)) throw new ForbiddenException({ error: 'FORBIDDEN' });
    if (!auth.viaInitData && !isLocalDirectRequest(req)) throw new ForbiddenException({ error: 'FORBIDDEN' });
    return true;
  }
}
