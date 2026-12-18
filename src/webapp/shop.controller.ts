import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AppConfigService } from '../config/app-config.service';
import { CategoriesService } from '../modules/categories/categories.service';
import { ProductsService } from '../modules/products/products.service';
import { TelegramFileService } from './telegram-file.service';
import { WebAppAuthGuard } from './webapp-auth.guard';
import { ProductQueryDto } from './webapp.dto';
import { serializeCategory, serializeProduct } from './webapp.serializers';

const SHOP_PAGE_SIZE = 20;

/** Catalogue for the Mini App. Everything except product photos requires a verified Telegram user. */
@Controller('api')
export class ShopController {
  constructor(
    private readonly config: AppConfigService,
    private readonly categories: CategoriesService,
    private readonly products: ProductsService,
    private readonly files: TelegramFileService,
  ) {}

  @Get('config')
  @UseGuards(WebAppAuthGuard)
  shopConfig() {
    const shop = this.config.shop;
    return {
      shopName: shop.name,
      currency: this.config.currency,
      contact: { phone: shop.phone ?? null, username: shop.username ?? null, hours: shop.hours ?? null },
      maxPerItem: this.config.maxCartItemQuantity,
    };
  }

  @Get('categories')
  @UseGuards(WebAppAuthGuard)
  async listCategories() {
    return (await this.categories.listForCustomers()).map(serializeCategory);
  }

  @Get('products')
  @UseGuards(WebAppAuthGuard)
  async listProducts(@Query() query: ProductQueryDto) {
    const page = await this.products.listForShop(
      { categoryIds: [...(query.categoryIds ?? []), ...(query.categoryId ? [query.categoryId] : [])], query: query.q },
      query.page ?? 0,
      SHOP_PAGE_SIZE,
    );
    return {
      page: page.page,
      pageCount: page.pageCount,
      total: page.total,
      items: page.items.map((p) => serializeProduct(p, this.config.maxCartItemQuantity)),
    };
  }

  @Get('products/:id')
  @UseGuards(WebAppAuthGuard)
  async getProduct(@Param('id', new ParseUUIDPipe()) id: string) {
    const product = await this.products.getForCustomer(id);
    if (!product) throw new NotFoundException({ error: 'NOT_FOUND' });
    return serializeProduct(product, this.config.maxCartItemQuantity);
  }

  /** Public (used by <img>): only photos of customer-visible products are served. */
  @Get('products/:id/photo')
  async photo(@Param('id', new ParseUUIDPipe()) id: string, @Res() res: Response): Promise<void> {
    const fileId = await this.products.getVisiblePhotoFileId(id);
    const file = fileId ? await this.files.get(fileId) : null;
    if (!file) {
      res.status(404).end();
      return;
    }
    res
      .status(200)
      .set({
        'Content-Type': file.contentType,
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(file.body);
  }
}
