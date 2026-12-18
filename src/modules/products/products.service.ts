import { Injectable } from '@nestjs/common';
import { Category, Prisma, Product, ProductVariant } from '@prisma/client';
import { Actor, AdminPolicy } from '../../common/guards/admin-policy.service';
import { DomainError } from '../../common/errors/domain-error';
import { cleanText } from '../../common/utils/html';
import { buildPage, normalizePage, Page } from '../../common/utils/pagination';
import { mapPrismaError } from '../../common/utils/prisma-errors';
import { validateInput } from '../../common/utils/validate';
import { PrismaService } from '../../database/prisma.service';
import { CreateProductDto, UpdateProductDto, UpdateVariantDto, VariantInputDto } from './products.dto';

export type ProductWithVariants = Product & { variants: ProductVariant[]; category: Category };

/** Products visible to customers: active, not deleted, in an active category. */
const VISIBLE: Prisma.ProductWhereInput = { isActive: true, isDeleted: false, category: { isActive: true } };
/** Products in a category, as main category or as an extra one. */
export const inCategory = (categoryId: string): Prisma.ProductWhereInput => ({
  OR: [{ categoryId }, { extraCategoryIds: { has: categoryId } }],
});

/** Max categories a customer can combine in one shop filter. */
export const MAX_FILTER_CATEGORIES = 5;

const VARIANTS_ACTIVE = { where: { isActive: true }, orderBy: { sizeMl: 'asc' as const } };
const VARIANTS_ALL = { orderBy: { sizeMl: 'asc' as const } };

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly adminPolicy: AdminPolicy,
  ) {}

  // ----------------------------- customer -----------------------------

  async listByCategory(categoryId: string, page: number, pageSize: number): Promise<Page<ProductWithVariants>> {
    return this.listVisible({ ...VISIBLE, ...inCategory(categoryId) }, page, pageSize);
  }

  async search(query: string, page: number, pageSize: number): Promise<Page<ProductWithVariants>> {
    const q = cleanText(query).slice(0, 64);
    if (q.length < 2) return buildPage([], 0, 0, pageSize);
    return this.listVisible(
      {
        ...VISIBLE,
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { brand: { contains: q, mode: 'insensitive' } },
        ],
      },
      page,
      pageSize,
    );
  }

  /**
   * Shop listing for the Mini App: optional category and search filters, newest first.
   * Several categories narrow the list: a product must be in every one of them
   * (e.g. "Erkaklar" + "Shampun" = men's shampoos).
   * Only customer-visible products (active, not deleted, active category).
   */
  async listForShop(
    filter: { categoryIds?: string[]; query?: string },
    page: number,
    pageSize: number,
  ): Promise<Page<ProductWithVariants>> {
    const where: Prisma.ProductWhereInput = { ...VISIBLE };
    const categoryIds = [...new Set(filter.categoryIds ?? [])].slice(0, MAX_FILTER_CATEGORIES);
    if (categoryIds.length) where.AND = categoryIds.map(inCategory);
    const q = filter.query ? cleanText(filter.query).slice(0, 64) : '';
    if (q.length >= 2) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { brand: { contains: q, mode: 'insensitive' } },
      ];
    }
    const p = normalizePage(page);
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: { variants: VARIANTS_ACTIVE, category: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: p * pageSize,
        take: pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);
    return buildPage(items, total, p, pageSize);
  }

  /** Photo file_id of a customer-visible product (used by the Mini App image proxy). */
  async getVisiblePhotoFileId(productId: string): Promise<string | null> {
    const product = await this.prisma.product.findFirst({
      where: { ...VISIBLE, id: productId },
      select: { photoFileId: true },
    });
    return product?.photoFileId ?? null;
  }

  /** Returns null when the product is not visible to customers. */
  async getForCustomer(productId: string): Promise<ProductWithVariants | null> {
    return this.prisma.product.findFirst({
      where: { ...VISIBLE, id: productId },
      include: { variants: VARIANTS_ACTIVE, category: true },
    });
  }

  private async listVisible(
    where: Prisma.ProductWhereInput,
    page: number,
    pageSize: number,
  ): Promise<Page<ProductWithVariants>> {
    const p = normalizePage(page);
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: { variants: VARIANTS_ACTIVE, category: true },
        orderBy: [{ brand: 'asc' }, { name: 'asc' }],
        skip: p * pageSize,
        take: pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);
    return buildPage(items, total, p, pageSize);
  }

  // ----------------------------- admin -----------------------------

  async adminList(
    actor: Actor,
    page: number,
    pageSize: number,
    categoryId?: string,
  ): Promise<Page<ProductWithVariants>> {
    this.adminPolicy.assertAdmin(actor);
    const p = normalizePage(page);
    const where: Prisma.ProductWhereInput = { isDeleted: false, ...(categoryId ? inCategory(categoryId) : {}) };
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: { variants: VARIANTS_ALL, category: true },
        orderBy: [{ isActive: 'desc' }, { brand: 'asc' }, { name: 'asc' }],
        skip: p * pageSize,
        take: pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);
    return buildPage(items, total, p, pageSize);
  }

  async adminGet(actor: Actor, productId: string): Promise<ProductWithVariants> {
    this.adminPolicy.assertAdmin(actor);
    const product = await this.prisma.product.findFirst({
      where: { id: productId, isDeleted: false },
      include: { variants: VARIANTS_ALL, category: true },
    });
    if (!product) throw new DomainError('NOT_FOUND');
    return product;
  }

  async create(actor: Actor, input: CreateProductDto): Promise<ProductWithVariants> {
    this.adminPolicy.assertAdmin(actor);
    const dto = validateInput(CreateProductDto, {
      ...input,
      name: cleanText(input.name ?? ''),
      brand: cleanText(input.brand ?? ''),
      description: (input.description ?? '').trim(),
    });
    const sizes = new Set(dto.variants.map((v) => v.sizeMl));
    if (sizes.size !== dto.variants.length) throw new DomainError('DUPLICATE');
    const extraCategoryIds = await this.checkExtraCategories(dto.categoryId, dto.extraCategoryIds ?? []);
    try {
      return await this.prisma.product.create({
        data: {
          categoryId: dto.categoryId,
          extraCategoryIds,
          name: dto.name,
          brand: dto.brand,
          description: dto.description,
          photoFileId: dto.photoFileId ?? null,
          variants: {
            create: dto.variants.map((v) => ({ sizeMl: v.sizeMl, price: v.price, stock: v.stock })),
          },
        },
        include: { variants: VARIANTS_ALL, category: true },
      });
    } catch (e) {
      throw mapPrismaError(e);
    }
  }

  async update(actor: Actor, productId: string, input: UpdateProductDto): Promise<ProductWithVariants> {
    this.adminPolicy.assertAdmin(actor);
    const dto = validateInput(UpdateProductDto, {
      ...input,
      ...(input.name !== undefined ? { name: cleanText(input.name) } : {}),
      ...(input.brand !== undefined ? { brand: cleanText(input.brand) } : {}),
      ...(input.description !== undefined ? { description: input.description.trim() } : {}),
    });
    const current = await this.adminGet(actor, productId);
    const data: Prisma.ProductUncheckedUpdateInput = { ...dto };
    if (dto.categoryId !== undefined || dto.extraCategoryIds !== undefined) {
      // Keep the extras consistent with the (possibly new) main category.
      data.extraCategoryIds = await this.checkExtraCategories(
        dto.categoryId ?? current.categoryId,
        dto.extraCategoryIds ?? current.extraCategoryIds ?? [],
      );
    }
    try {
      return await this.prisma.product.update({
        where: { id: productId },
        data,
        include: { variants: VARIANTS_ALL, category: true },
      });
    } catch (e) {
      throw mapPrismaError(e);
    }
  }

  /** Dedupes the extra categories, drops the main one and checks that they all exist. */
  private async checkExtraCategories(mainId: string, extraIds: string[]): Promise<string[]> {
    const ids = [...new Set(extraIds)].filter((id) => id !== mainId);
    if (ids.length) {
      const found = await this.prisma.category.count({ where: { id: { in: ids } } });
      if (found !== ids.length) throw new DomainError('VALIDATION', { field: 'categories' });
    }
    return ids;
  }

  async setActive(actor: Actor, productId: string, isActive: boolean): Promise<ProductWithVariants> {
    this.adminPolicy.assertAdmin(actor);
    await this.adminGet(actor, productId);
    return this.prisma.product.update({
      where: { id: productId },
      data: { isActive },
      include: { variants: VARIANTS_ALL, category: true },
    });
  }

  /**
   * Hard-deletes a product that was never ordered; otherwise soft-deletes it so that
   * order history keeps its references. Either way it disappears from carts.
   */
  async delete(actor: Actor, productId: string): Promise<'deleted' | 'archived'> {
    this.adminPolicy.assertAdmin(actor);
    await this.adminGet(actor, productId);
    return this.prisma.$transaction(async (tx) => {
      const ordered = await tx.orderItem.count({ where: { variant: { productId } } });
      await tx.cartItem.deleteMany({ where: { variant: { productId } } });
      if (ordered > 0) {
        await tx.product.update({ where: { id: productId }, data: { isDeleted: true, isActive: false } });
        return 'archived' as const;
      }
      await tx.product.delete({ where: { id: productId } });
      return 'deleted' as const;
    });
  }

  async addVariant(actor: Actor, productId: string, input: VariantInputDto): Promise<ProductVariant> {
    this.adminPolicy.assertAdmin(actor);
    const dto = validateInput(VariantInputDto, input);
    await this.adminGet(actor, productId);
    try {
      return await this.prisma.productVariant.create({ data: { productId, ...dto } });
    } catch (e) {
      throw mapPrismaError(e);
    }
  }

  async getVariant(actor: Actor, variantId: string): Promise<ProductVariant & { product: Product }> {
    this.adminPolicy.assertAdmin(actor);
    const variant = await this.prisma.productVariant.findFirst({
      where: { id: variantId, product: { isDeleted: false } },
      include: { product: true },
    });
    if (!variant) throw new DomainError('NOT_FOUND');
    return variant;
  }

  async updateVariant(actor: Actor, variantId: string, input: UpdateVariantDto): Promise<ProductVariant> {
    this.adminPolicy.assertAdmin(actor);
    const dto = validateInput(UpdateVariantDto, input);
    await this.getVariant(actor, variantId);
    return this.prisma.productVariant.update({ where: { id: variantId }, data: dto });
  }

  async setVariantActive(actor: Actor, variantId: string, isActive: boolean): Promise<ProductVariant> {
    this.adminPolicy.assertAdmin(actor);
    await this.getVariant(actor, variantId);
    return this.prisma.$transaction(async (tx) => {
      if (!isActive) await tx.cartItem.deleteMany({ where: { variantId } });
      return tx.productVariant.update({ where: { id: variantId }, data: { isActive } });
    });
  }

  /** Deletes a size that was never ordered; otherwise deactivates it. */
  async deleteVariant(actor: Actor, variantId: string): Promise<'deleted' | 'archived'> {
    this.adminPolicy.assertAdmin(actor);
    await this.getVariant(actor, variantId);
    return this.prisma.$transaction(async (tx) => {
      const ordered = await tx.orderItem.count({ where: { variantId } });
      await tx.cartItem.deleteMany({ where: { variantId } });
      if (ordered > 0) {
        await tx.productVariant.update({ where: { id: variantId }, data: { isActive: false } });
        return 'archived' as const;
      }
      await tx.productVariant.delete({ where: { id: variantId } });
      return 'deleted' as const;
    });
  }
}
