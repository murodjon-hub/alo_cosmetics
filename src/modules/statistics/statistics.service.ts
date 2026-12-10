import { Injectable } from '@nestjs/common';
import { OrderStatus, UserRole } from '@prisma/client';
import { Actor, AdminPolicy } from '../../common/guards/admin-policy.service';
import { PrismaService } from '../../database/prisma.service';

export interface BestSeller {
  productName: string;
  brand: string;
  quantity: number;
  revenue: number;
}

export interface StatisticsOverview {
  totalCustomers: number;
  totalOrders: number;
  byStatus: Record<OrderStatus, number>;
  deliveredSales: number;
  bestSellers: BestSeller[];
}

@Injectable()
export class StatisticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminPolicy: AdminPolicy,
  ) {}

  /** Only DELIVERED orders count as completed sales (revenue and best sellers). */
  async overview(actor: Actor, bestSellerLimit = 5): Promise<StatisticsOverview> {
    this.adminPolicy.assertAdmin(actor);
    const [totalCustomers, grouped, delivered, best] = await this.prisma.$transaction([
      this.prisma.user.count({ where: { role: UserRole.CUSTOMER } }),
      this.prisma.order.groupBy({ by: ['status'], orderBy: { status: 'asc' }, _count: { _all: true } }),
      this.prisma.order.aggregate({ where: { status: OrderStatus.DELIVERED }, _sum: { totalAmount: true } }),
      this.prisma.orderItem.groupBy({
        by: ['productName', 'brand'],
        where: { order: { status: OrderStatus.DELIVERED } },
        _sum: { quantity: true, lineTotal: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: bestSellerLimit,
      }),
    ]);

    const byStatus = Object.values(OrderStatus).reduce(
      (acc, s) => ({ ...acc, [s]: 0 }),
      {} as Record<OrderStatus, number>,
    );
    let totalOrders = 0;
    for (const row of grouped) {
      const count = typeof row._count === 'object' && row._count ? (row._count._all ?? 0) : 0;
      byStatus[row.status] = count;
      totalOrders += count;
    }

    return {
      totalCustomers,
      totalOrders,
      byStatus,
      deliveredSales: delivered._sum.totalAmount ?? 0,
      bestSellers: best.map((b) => ({
        productName: b.productName,
        brand: b.brand,
        quantity: b._sum?.quantity ?? 0,
        revenue: b._sum?.lineTotal ?? 0,
      })),
    };
  }
}
