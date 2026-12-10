import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Telegraf } from 'telegraf';
import { TELEGRAF_BOT } from '../bot/bot.constants';
import { BotContext } from '../bot/bot.types';
import { WebAppUserAuth } from '../common/decorators/web-app-user.decorator';
import { DomainError } from '../common/errors/domain-error';
import { safeErrorSerializer } from '../common/utils/log-redact';
import { AppConfigService } from '../config/app-config.service';
import { CategoriesService } from '../modules/categories/categories.service';
import { OrdersService } from '../modules/orders/orders.service';
import { CreateProductDto, UpdateProductDto, UpdateVariantDto, VariantInputDto } from '../modules/products/products.dto';
import { ProductsService } from '../modules/products/products.service';
import { StatisticsService } from '../modules/statistics/statistics.service';
import { UsersService } from '../modules/users/users.service';
import {
  AdminOrdersQueryDto,
  AdminProductsQueryDto,
  CategoryCreateDto,
  CategoryUpdateDto,
  ChangeStatusDto,
  SetActiveDto,
} from './admin.dto';
import {
  serializeAdminCategory,
  serializeAdminOrder,
  serializeAdminOrderSummary,
  serializeAdminProduct,
  serializeCustomer,
} from './admin.serializers';
import { TelegramFileService } from './telegram-file.service';
import { WebAppAdminGuard } from './webapp-admin.guard';
import { WebAppAuth, WebAppAuthGuard } from './webapp-auth.guard';
import { PageQueryDto } from './webapp.dto';

const PAGE_SIZE = 20;
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const uuid = () => new ParseUUIDPipe();

function isImage(b: Buffer): boolean {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8) return true; // JPEG
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true; // PNG
  return b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP';
}

/**
 * Admin page API. Two layers of authorization: WebAppAdminGuard here, and every business
 * service re-checks AdminPolicy with the verified actor.
 */
@Controller('api/admin')
@UseGuards(WebAppAuthGuard, WebAppAdminGuard)
export class AdminController {
  private readonly logger = new Logger(AdminController.name);

  constructor(
    private readonly config: AppConfigService,
    private readonly categories: CategoriesService,
    private readonly products: ProductsService,
    private readonly orders: OrdersService,
    private readonly users: UsersService,
    private readonly statistics: StatisticsService,
    private readonly files: TelegramFileService,
    @Inject(TELEGRAF_BOT) private readonly bot: Telegraf<BotContext>,
  ) {}

  @Get('overview')
  async overview(@WebAppUserAuth() auth: WebAppAuth) {
    return {
      shopName: this.config.shop.name,
      currency: this.config.currency,
      adminName: auth.user.firstName,
      stats: await this.statistics.overview(auth.actor, 10),
    };
  }

  // ----------------------------- orders -----------------------------

  @Get('orders')
  async listOrders(@WebAppUserAuth() auth: WebAppAuth, @Query() query: AdminOrdersQueryDto) {
    const page = await this.orders.adminList(auth.actor, { status: query.status }, query.page ?? 0, PAGE_SIZE);
    return { page: page.page, pageCount: page.pageCount, total: page.total, items: page.items.map(serializeAdminOrderSummary) };
  }

  @Get('orders/:id')
  async getOrder(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string) {
    return serializeAdminOrder(await this.orders.adminGet(auth.actor, id));
  }

  /** Customer notifications are sent by the same order-event listeners the chat bot uses. */
  @Post('orders/:id/status')
  @HttpCode(200)
  async changeStatus(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string, @Body() body: ChangeStatusDto) {
    const result = await this.orders.changeStatus(auth.actor, id, body.status, body.reason);
    return serializeAdminOrder(result.order);
  }

  // ----------------------------- products -----------------------------

  @Get('products')
  async listProducts(@WebAppUserAuth() auth: WebAppAuth, @Query() query: AdminProductsQueryDto) {
    const page = await this.products.adminList(auth.actor, query.page ?? 0, PAGE_SIZE, query.categoryId);
    return { page: page.page, pageCount: page.pageCount, total: page.total, items: page.items.map(serializeAdminProduct) };
  }

  @Get('products/:id')
  async getProduct(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string) {
    return serializeAdminProduct(await this.products.adminGet(auth.actor, id));
  }

  @Post('products')
  async createProduct(@WebAppUserAuth() auth: WebAppAuth, @Body() body: CreateProductDto) {
    // The photo is attached afterwards through the upload endpoint (never a client-supplied file_id).
    return serializeAdminProduct(await this.products.create(auth.actor, { ...body, photoFileId: undefined }));
  }

  @Patch('products/:id')
  async updateProduct(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string, @Body() body: UpdateProductDto) {
    return serializeAdminProduct(await this.products.update(auth.actor, id, { ...body, photoFileId: undefined }));
  }

  @Post('products/:id/active')
  @HttpCode(200)
  async setProductActive(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string, @Body() body: SetActiveDto) {
    return serializeAdminProduct(await this.products.setActive(auth.actor, id, body.isActive));
  }

  @Delete('products/:id')
  async deleteProduct(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string) {
    return { result: await this.products.delete(auth.actor, id) };
  }

  /** Photo of any (also hidden) product; the public photo route serves only customer-visible ones. */
  @Get('products/:id/photo')
  async photo(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string, @Res() res: Response): Promise<void> {
    const product = await this.products.adminGet(auth.actor, id);
    const file = product.photoFileId ? await this.files.get(product.photoFileId) : null;
    if (!file) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    res
      .status(200)
      .set({ 'Content-Type': file.contentType, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' })
      .send(file.body);
  }

  /**
   * Photos are stored as Telegram file_ids, so the uploaded image (raw request body) is sent
   * to the admin's own chat with the bot and the resulting file_id is saved on the product.
   */
  @Post('products/:id/photo')
  @HttpCode(200)
  async uploadPhoto(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string, @Req() req: Request) {
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || body.length > MAX_PHOTO_BYTES || !isImage(body)) {
      throw new DomainError('VALIDATION', { field: 'photo' });
    }
    const product = await this.products.adminGet(auth.actor, id);
    let fileId: string;
    try {
      const message = await this.bot.telegram.sendPhoto(
        Number(auth.user.telegramId),
        { source: body },
        { caption: `🖼 ${product.brand} — ${product.name}`.slice(0, 1024), disable_notification: true },
      );
      fileId = message.photo[message.photo.length - 1].file_id;
    } catch (err) {
      this.logger.warn({ err: safeErrorSerializer(err) }, 'Could not upload a product photo to Telegram');
      throw new HttpException({ error: 'PHOTO_UPLOAD_FAILED' }, HttpStatus.BAD_GATEWAY);
    }
    return serializeAdminProduct(await this.products.update(auth.actor, id, { photoFileId: fileId }));
  }

  // ----------------------------- variants (sizes) -----------------------------

  @Post('products/:id/variants')
  async addVariant(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string, @Body() body: VariantInputDto) {
    await this.products.addVariant(auth.actor, id, body);
    return serializeAdminProduct(await this.products.adminGet(auth.actor, id));
  }

  @Patch('variants/:id')
  async updateVariant(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string, @Body() body: UpdateVariantDto) {
    const variant = await this.products.updateVariant(auth.actor, id, body);
    return serializeAdminProduct(await this.products.adminGet(auth.actor, variant.productId));
  }

  @Post('variants/:id/active')
  @HttpCode(200)
  async setVariantActive(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string, @Body() body: SetActiveDto) {
    const variant = await this.products.setVariantActive(auth.actor, id, body.isActive);
    return serializeAdminProduct(await this.products.adminGet(auth.actor, variant.productId));
  }

  @Delete('variants/:id')
  async deleteVariant(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string) {
    const variant = await this.products.getVariant(auth.actor, id);
    const result = await this.products.deleteVariant(auth.actor, id);
    return { result, product: serializeAdminProduct(await this.products.adminGet(auth.actor, variant.productId)) };
  }

  // ----------------------------- categories -----------------------------

  @Get('categories')
  async listCategories(@WebAppUserAuth() auth: WebAppAuth) {
    return (await this.categories.listAll(auth.actor)).map(serializeAdminCategory);
  }

  @Post('categories')
  async createCategory(@WebAppUserAuth() auth: WebAppAuth, @Body() body: CategoryCreateDto) {
    const created = await this.categories.create(auth.actor, body.name);
    return serializeAdminCategory(await this.categories.get(auth.actor, created.id));
  }

  @Patch('categories/:id')
  async updateCategory(@WebAppUserAuth() auth: WebAppAuth, @Param('id', uuid()) id: string, @Body() body: CategoryUpdateDto) {
    await this.categories.get(auth.actor, id); // 404 for unknown ids
    if (body.name !== undefined) await this.categories.rename(auth.actor, id, body.name);
    if (body.isActive !== undefined) await this.categories.setActive(auth.actor, id, body.isActive);
    return serializeAdminCategory(await this.categories.get(auth.actor, id));
  }

  // ----------------------------- customers -----------------------------

  @Get('customers')
  async listCustomers(@WebAppUserAuth() auth: WebAppAuth, @Query() query: PageQueryDto) {
    const page = await this.users.listCustomers(auth.actor, query.page ?? 0, PAGE_SIZE);
    return { page: page.page, pageCount: page.pageCount, total: page.total, items: page.items.map(serializeCustomer) };
  }
}
