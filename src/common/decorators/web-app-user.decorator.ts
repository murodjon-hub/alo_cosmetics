import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { WebAppAuth, WebAppRequest } from '../../webapp/webapp-auth.guard';

/** Injects the Telegram-verified Mini App user set by WebAppAuthGuard. */
export const WebAppUserAuth = createParamDecorator((_data: unknown, ctx: ExecutionContext): WebAppAuth => {
  const auth = ctx.switchToHttp().getRequest<WebAppRequest>().webAppAuth;
  if (!auth) throw new UnauthorizedException({ error: 'UNAUTHORIZED' });
  return auth;
});
