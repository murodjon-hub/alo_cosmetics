import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { SessionData } from '../bot.types';

/** Telegraf SessionStore backed by PostgreSQL, so dialogues survive restarts and deploys. */
export class PrismaSessionStore {
  constructor(private readonly prisma: PrismaService) {}

  async get(key: string): Promise<SessionData | undefined> {
    const row = await this.prisma.botSession.findUnique({ where: { key } });
    return (row?.data as SessionData | undefined) ?? undefined;
  }

  async set(key: string, value: SessionData): Promise<void> {
    const data = value as unknown as Prisma.InputJsonValue;
    await this.prisma.botSession.upsert({ where: { key }, create: { key, data }, update: { data } });
  }

  async delete(key: string): Promise<void> {
    await this.prisma.botSession.deleteMany({ where: { key } });
  }

  /** Remove sessions untouched for `days` days. */
  async purgeOlderThan(days: number): Promise<number> {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const res = await this.prisma.botSession.deleteMany({ where: { updatedAt: { lt: cutoff } } });
    return res.count;
  }
}
