import { Injectable } from '@nestjs/common';
import { Category } from '@prisma/client';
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
    const categories = await this.prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { products: { where: { isActive: true, isDeleted: false } } } } },
    });
    return categories
      .map(({ _count, ...c }) => ({ ...c, productCount: _count.products }))
      .filter((c) => c.productCount > 0);
  }

  findActive(id: string): Promise<Category | null> {
    return this.prisma.category.findFirst({ where: { id, isActive: true } });
  }

  // ----------------------------- admin -----------------------------

  async listAll(actor: Actor): Promise<CategoryWithCount[]> {
    this.adminPolicy.assertAdmin(actor);
    const categories = await this.prisma.category.findMany({
      orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { products: { where: { isDeleted: false } } } } },
    });
    return categories.map(({ _count, ...c }) => ({ ...c, productCount: _count.products }));
  }

  async get(actor: Actor, id: string): Promise<CategoryWithCount> {
    this.adminPolicy.assertAdmin(actor);
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: { _count: { select: { products: { where: { isDeleted: false } } } } },
    });
    if (!category) throw new DomainError('NOT_FOUND');
    const { _count, ...rest } = category;
    return { ...rest, productCount: _count.products };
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
