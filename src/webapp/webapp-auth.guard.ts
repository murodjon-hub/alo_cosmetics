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
const USER_CACHE_TTL_MS = 5 * 60_000;
const USER_CACHE_MAX = 10_000;

@Injectable()
export class WebAppAuthGuard implements CanActivate {
  /**
   * Recently registered users, keyed by Telegram id. The Mini App fires several API calls per
   * screen; without this each one would write the user to the database (a slow round trip to
   * Atlas). Same approach as the chat bot's authMiddleware. Concurrent first calls share one write.
   */
  private readonly recent = new Map<number, { user: Promise<User>; fingerprint: string; at: number }>();

  constructor(
    private readonly config: AppConfigService,
    private readonly users: UsersService,
  ) {}

  private registerCached(tgUser: WebAppUser): Promise<User> {
    const fingerprint = [tgUser.username, tgUser.first_name, tgUser.last_name, tgUser.language_code].join('|');
    const hit = this.recent.get(tgUser.id);
    if (hit && hit.fingerprint === fingerprint && Date.now() - hit.at < USER_CACHE_TTL_MS) return hit.user;
    const user = this.users.registerOrUpdate(tgUser);
    if (this.recent.size >= USER_CACHE_MAX) this.recent.clear();
    this.recent.set(tgUser.id, { user, fingerprint, at: Date.now() });
    user.catch(() => this.recent.delete(tgUser.id)); // never cache a failed write
    return user;
  }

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

    const user = await this.registerCached(tgUser);
    req.webAppAuth = { user, actor: this.users.toActor(user), viaInitData: header.startsWith('tma ') };
    return true;
  }
}
