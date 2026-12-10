import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import type { User } from '@prisma/client';
import type { Request } from 'express';
import { Actor } from '../common/guards/admin-policy.service';
import { AppConfigService } from '../config/app-config.service';
import { UsersService } from '../modules/users/users.service';
import { validateInitData, WebAppUser } from './init-data';

export interface WebAppAuth {
  user: User;
  actor: Actor;
  /** true when the identity was proven by Telegram-signed initData (false: dev browser preview). */
  viaInitData: boolean;
}

export type WebAppRequest = Request & { webAppAuth?: WebAppAuth };

/**
 * Authenticates Mini App API calls with `Authorization: tma <initData>`, verified against the
 * bot token. The verified Telegram user is registered/refreshed exactly like in the chat bot.
 * Development-only browser preview: when NODE_ENV != production and WEBAPP_DEV_USER_ID is set,
 * requests without initData act as that user.
 */
@Injectable()
export class WebAppAuthGuard implements CanActivate {
  constructor(
    private readonly config: AppConfigService,
    private readonly users: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<WebAppRequest>();
    const header = req.headers.authorization ?? '';
    let tgUser: WebAppUser | null = null;

    if (header.startsWith('tma ')) {
      tgUser = validateInitData(header.slice(4), this.config.botToken);
    } else if (!header && this.config.webAppDevUserId !== undefined) {
      tgUser = { id: Number(this.config.webAppDevUserId), first_name: 'Preview' };
    }
    if (!tgUser) throw new UnauthorizedException({ error: 'UNAUTHORIZED' });

    const user = await this.users.registerOrUpdate(tgUser);
    req.webAppAuth = { user, actor: this.users.toActor(user), viaInitData: header.startsWith('tma ') };
    return true;
  }
}
