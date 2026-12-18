import { Injectable } from '@nestjs/common';
import { Category, Prisma } from '@prisma/client';
import { IsString, Length } from 'class-validator';
import { Actor, AdminPolicy } from '../../common/guards/admin-policy.service';
import { DomainError } from '../../common/errors/domain-error';
import { cleanText } from '../../common/utils/html';
import { mapPrismaError } from '../../common/utils/prisma-errors';
import { validateInput } from '../../common/utils/validate';
import { PrismaService } from '../../database/prisma.service';

export class CategoryNameDto {
  @IsString()
  @Length(2, 64)
  name: string;
}

export type CategoryWithCount = Category & { productCount: number };

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminPolicy: AdminPolicy,
  ) {}

  /** Customer view: active categories that contain at least one visible product. */
  async listForCustomers(): Promise<CategoryWithCount[]> {
    const [categories, counts] = await Promise.all([
      this.prisma.category.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
      // Visible = active product whose main category is active too.
      this.productCounts({ isActive: true, isDeleted: false, category: { isActive: true } }),
    ]);
    return categories.map((c) => ({ ...c, productCount: counts.get(c.id) ?? 0 })).filter((c) => c.productCount > 0);
  }

  /**
   * Products per category, counting both the main and the extra categories of each product.
   * One small query (two id fields per product) instead of one count per category.
   */
  private async productCounts(where: Prisma.ProductWhereInput): Promise<Map<string, number>> {
    const products = await this.prisma.product.findMany({ where, select: { categoryId: true, extraCategoryIds: true } });
    const counts = new Map<string, number>();
    for (const p of products) {
      for (const id of new Set([p.categoryId, ...(p.extraCategoryIds ?? [])])) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }

  findActive(id: string): Promise<Category | null> {
    return this.prisma.category.findFirst({ where: { id, isActive: true } });
  }

  // ----------------------------- admin -----------------------------

  async listAll(actor: Actor): Promise<CategoryWithCount[]> {
    this.adminPolicy.assertAdmin(actor);
    const [categories, counts] = await Promise.all([
      this.prisma.category.findMany({ orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }] }),
      this.productCounts({ isDeleted: false }),
    ]);
    return categories.map((c) => ({ ...c, productCount: counts.get(c.id) ?? 0 }));
  }

  async get(actor: Actor, id: string): Promise<CategoryWithCount> {
    this.adminPolicy.assertAdmin(actor);
    const [category, productCount] = await Promise.all([
      this.prisma.category.findUnique({ where: { id } }),
      this.prisma.product.count({
        where: { isDeleted: false, OR: [{ categoryId: id }, { extraCategoryIds: { has: id } }] },
      }),
    ]);
    if (!category) throw new DomainError('NOT_FOUND');
    return { ...category, productCount };
  }

  async create(actor: Actor, name: string): Promise<Category> {
    this.adminPolicy.assertAdmin(actor);
    const dto = validateInput(CategoryNameDto, { name: cleanText(name) });
    try {
      return await this.prisma.category.create({ data: { name: dto.name } });
    } catch (e) {
      throw mapPrismaError(e);
    }
  }

  async rename(actor: Actor, id: string, name: string): Promise<Category> {
    this.adminPolicy.assertAdmin(actor);
    const dto = validateInput(CategoryNameDto, { name: cleanText(name) });
    try {
      return await this.prisma.category.update({ where: { id }, data: { name: dto.name } });
    } catch (e) {
      throw mapPrismaError(e);
    }
  }

  /** Categories are never hard-deleted (products and orders reference them); they are deactivated. */
  async setActive(actor: Actor, id: string, isActive: boolean): Promise<Category> {
    this.adminPolicy.assertAdmin(actor);
    try {
      return await this.prisma.category.update({ where: { id }, data: { isActive } });
    } catch (e) {
      throw mapPrismaError(e);
    }
  }
}
