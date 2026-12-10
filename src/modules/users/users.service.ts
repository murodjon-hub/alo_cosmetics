import { Injectable } from '@nestjs/common';
import { OrderStatus, User, UserRole } from '@prisma/client';
import { Actor, AdminPolicy } from '../../common/guards/admin-policy.service';
import { DomainError } from '../../common/errors/domain-error';
import { buildPage, normalizePage, Page } from '../../common/utils/pagination';
import { PrismaService } from '../../database/prisma.service';

export interface TelegramProfile {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  language_code?: string;
}

export interface CustomerSummary {
  user: User;
  orderCount: number;
  deliveredTotal: number;
}

const clip = (v: string | undefined, max: number): string | null => (v ? v.slice(0, max) : null);

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminPolicy: AdminPolicy,
  ) {}

  /** Register a Telegram user on first contact, refresh profile fields afterwards. */
  async registerOrUpdate(profile: TelegramProfile): Promise<User> {
    const telegramId = BigInt(profile.id);
    const role = this.adminPolicy.isAdmin(telegramId) ? UserRole.ADMIN : UserRole.CUSTOMER;
    const data = {
      username: clip(profile.username, 64),
      firstName: clip(profile.first_name, 128),
      lastName: clip(profile.last_name, 128),
      languageCode: clip(profile.language_code, 8),
      role,
      isBlocked: false,
    };
    return this.prisma.user.upsert({
      where: { telegramId },
      create: { telegramId, ...data },
      update: data,
    });
  }

  toActor(user: Pick<User, 'id' | 'telegramId'>): Actor {
    return { userId: user.id, telegramId: user.telegramId };
  }

  findByTelegramId(telegramId: bigint): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { telegramId } });
  }

  /** Called when Telegram reports the user blocked the bot (403). */
  async markBlocked(telegramId: bigint): Promise<void> {
    await this.prisma.user.updateMany({ where: { telegramId }, data: { isBlocked: true } });
  }

  // ----------------------------- admin -----------------------------

  async listCustomers(actor: Actor, page: number, pageSize: number): Promise<Page<User>> {
    this.adminPolicy.assertAdmin(actor);
    const p = normalizePage(page);
    const where = { role: UserRole.CUSTOMER };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, skip: p * pageSize, take: pageSize }),
      this.prisma.user.count({ where }),
    ]);
    return buildPage(items, total, p, pageSize);
  }

  async getCustomer(actor: Actor, userId: string): Promise<CustomerSummary> {
    this.adminPolicy.assertAdmin(actor);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new DomainError('NOT_FOUND');
    const [orderCount, delivered] = await this.prisma.$transaction([
      this.prisma.order.count({ where: { userId } }),
      this.prisma.order.aggregate({
        where: { userId, status: OrderStatus.DELIVERED },
        _sum: { totalAmount: true },
      }),
    ]);
    return { user, orderCount, deliveredTotal: delivered._sum.totalAmount ?? 0 };
  }
}
