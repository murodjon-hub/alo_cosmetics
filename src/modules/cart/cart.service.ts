import { Injectable } from '@nestjs/common';
import { CartItem, Category, Product, ProductVariant } from '@prisma/client';
import { DomainError } from '../../common/errors/domain-error';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService, Tx } from '../../database/prisma.service';

type VariantFull = ProductVariant & { product: Product & { category: Category } };

export interface CartLine {
  itemId: string;
  variantId: string;
  productId: string;
  photoFileId: string | null;
  productName: string;
  brand: string;
  sizeMl: number;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  stock: number;
  /** false when the product/size was deactivated or stock dropped below the quantity. */
  available: boolean;
}

export interface AddToCartResult {
  item: CartItem;
  productName: string;
  sizeMl: number;
  /** Quantity of this size in the cart after the operation. */
  quantity: number;
}

export interface CartView {
  lines: CartLine[];
  total: number;
  itemCount: number;
  hasUnavailable: boolean;
}

export function isVariantPurchasable(v: VariantFull): boolean {
  return v.isActive && v.product.isActive && !v.product.isDeleted && v.product.category.isActive;
}

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
  ) {}

  async getCart(userId: string): Promise<CartView> {
    const items = await this.prisma.cartItem.findMany({
      where: { userId },
      include: { variant: { include: { product: { include: { category: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    return toCartView(items);
  }

  async countItems(userId: string): Promise<number> {
    const agg = await this.prisma.cartItem.aggregate({ where: { userId }, _sum: { quantity: true } });
    return agg._sum.quantity ?? 0;
  }

  /** Add quantity of a variant; rejects inactive products and quantities above stock. */
  async add(userId: string, variantId: string, quantity = 1): Promise<AddToCartResult> {
    if (!Number.isInteger(quantity) || quantity < 1) throw new DomainError('VALIDATION', { field: 'quantity' });
    return this.prisma.$transaction(async (tx) => {
      const variant = await this.loadVariant(tx, variantId);
      const existing = await tx.cartItem.findUnique({ where: { userId_variantId: { userId, variantId } } });
      const desired = (existing?.quantity ?? 0) + quantity;
      this.assertQuantity(variant, desired);
      const item = await tx.cartItem.upsert({
        where: { userId_variantId: { userId, variantId } },
        create: { userId, variantId, quantity },
        update: { quantity: desired },
      });
      return { item, productName: variant.product.name, sizeMl: variant.sizeMl, quantity: item.quantity };
    });
  }

  /** Set the quantity of one of the user's own cart lines; 0 removes it. */
  async setQuantity(userId: string, itemId: string, quantity: number): Promise<CartItem | null> {
    if (!Number.isInteger(quantity) || quantity < 0) throw new DomainError('VALIDATION', { field: 'quantity' });
    return this.prisma.$transaction(async (tx) => {
      const item = await tx.cartItem.findFirst({ where: { id: itemId, userId } });
      if (!item) throw new DomainError('NOT_FOUND');
      if (quantity === 0) {
        await tx.cartItem.delete({ where: { id: item.id } });
        return null;
      }
      if (quantity > item.quantity) {
        const variant = await this.loadVariant(tx, item.variantId);
        this.assertQuantity(variant, quantity);
      }
      return tx.cartItem.update({ where: { id: item.id }, data: { quantity } });
    });
  }

  async changeQuantity(userId: string, itemId: string, delta: number): Promise<CartItem | null> {
    const item = await this.prisma.cartItem.findFirst({ where: { id: itemId, userId } });
    if (!item) throw new DomainError('NOT_FOUND');
    return this.setQuantity(userId, itemId, Math.max(0, item.quantity + delta));
  }

  async remove(userId: string, itemId: string): Promise<void> {
    const res = await this.prisma.cartItem.deleteMany({ where: { id: itemId, userId } });
    if (res.count === 0) throw new DomainError('NOT_FOUND');
  }

  async clear(userId: string): Promise<void> {
    await this.prisma.cartItem.deleteMany({ where: { userId } });
  }

  private async loadVariant(tx: Tx, variantId: string): Promise<VariantFull> {
    const variant = await tx.productVariant.findUnique({
      where: { id: variantId },
      include: { product: { include: { category: true } } },
    });
    if (!variant || !isVariantPurchasable(variant)) throw new DomainError('PRODUCT_UNAVAILABLE');
    return variant;
  }

  private assertQuantity(variant: VariantFull, desired: number): void {
    const max = this.config.maxCartItemQuantity;
    if (desired > max) throw new DomainError('CART_LIMIT', { max });
    if (desired > variant.stock) {
      throw new DomainError('OUT_OF_STOCK', {
        name: variant.product.name,
        size: variant.sizeMl,
        available: variant.stock,
      });
    }
  }
}

export function toCartView(items: (CartItem & { variant: VariantFull })[]): CartView {
  const lines: CartLine[] = items.map((item) => {
    const v = item.variant;
    const available = isVariantPurchasable(v) && v.stock >= item.quantity;
    return {
      itemId: item.id,
      variantId: v.id,
      productId: v.productId,
      photoFileId: v.product.photoFileId,
      productName: v.product.name,
      brand: v.product.brand,
      sizeMl: v.sizeMl,
      unitPrice: v.price,
      quantity: item.quantity,
      lineTotal: v.price * item.quantity,
      stock: v.stock,
      available,
    };
  });
  return {
    lines,
    total: lines.reduce((sum, l) => sum + l.lineTotal, 0),
    itemCount: lines.reduce((sum, l) => sum + l.quantity, 0),
    hasUnavailable: lines.some((l) => !l.available),
  };
}
