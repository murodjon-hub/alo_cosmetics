import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { WebAppUserAuth } from '../common/decorators/web-app-user.decorator';
import { DomainError } from '../common/errors/domain-error';
import { AdminPolicy } from '../common/guards/admin-policy.service';
import { normalizePhone } from '../common/utils/validate';
import { RateLimitService } from '../bot/services/rate-limit.service';
import { NotificationService } from '../bot/services/notification.service';
import { CartService } from '../modules/cart/cart.service';
import { OrdersService } from '../modules/orders/orders.service';
import { UsersService } from '../modules/users/users.service';
import { WebAppAuth, WebAppAuthGuard } from './webapp-auth.guard';
import { AddCartItemDto, PageQueryDto, SetQuantityDto, WebCheckoutDto } from './webapp.dto';
import { serializeCart, serializeOrder, serializeOrderSummary } from './webapp.serializers';

const ORDERS_PAGE_SIZE = 20;

/**
 * Customer data for the Mini App. Every call is scoped to the verified Telegram user:
 * the user id never comes from the request body or URL.
 */
@Controller('api')
@UseGuards(WebAppAuthGuard)
export class CustomerController {
  constructor(
    private readonly cart: CartService,
    private readonly orders: OrdersService,
    private readonly rateLimit: RateLimitService,
    private readonly notifications: NotificationService,
    private readonly adminPolicy: AdminPolicy,
    private readonly users: UsersService,
  ) {}

  @Get('me')
  async me(@WebAppUserAuth() auth: WebAppAuth) {
    // Fresh read: the guard's user may be cached, but checkout updates fullName/phone (form prefill).
    const u = (await this.users.findByTelegramId(auth.user.telegramId)) ?? auth.user;
    return {
      firstName: u.firstName,
      fullName: u.fullName,
      phone: u.phone,
      languageCode: u.languageCode,
      // UI hint only (shows the admin link); the admin API checks authorization itself.
      isAdmin: this.adminPolicy.isAdmin(u.telegramId),
    };
  }

  @Get('cart')
  async getCart(@WebAppUserAuth() auth: WebAppAuth) {
    return serializeCart(await this.cart.getCart(auth.user.id));
  }

  @Post('cart/items')
  async addItem(@WebAppUserAuth() auth: WebAppAuth, @Body() body: AddCartItemDto) {
    this.rateLimit.consume('addToCart', auth.user.telegramId);
    await this.cart.add(auth.user.id, body.variantId, body.quantity);
    return serializeCart(await this.cart.getCart(auth.user.id));
  }

  @Patch('cart/items/:itemId')
  async setQuantity(
    @WebAppUserAuth() auth: WebAppAuth,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @Body() body: SetQuantityDto,
  ) {
    await this.cart.setQuantity(auth.user.id, itemId, body.quantity);
    return serializeCart(await this.cart.getCart(auth.user.id));
  }

  @Delete('cart/items/:itemId')
  async removeItem(@WebAppUserAuth() auth: WebAppAuth, @Param('itemId', new ParseUUIDPipe()) itemId: string) {
    await this.cart.remove(auth.user.id, itemId);
    return serializeCart(await this.cart.getCart(auth.user.id));
  }

  @Post('checkout')
  @HttpCode(200)
  async checkout(@WebAppUserAuth() auth: WebAppAuth, @Body() body: WebCheckoutDto) {
    const phone = normalizePhone(body.phone);
    if (!phone) throw new DomainError('VALIDATION', { field: 'phone' });
    this.rateLimit.consume('checkout', auth.user.telegramId);
    const result = await this.rateLimit.userLock.run(`checkout:${auth.user.id}`, () =>
      this.orders.checkout(
        auth.user.id,
        { customerName: body.customerName, phone, address: body.address, note: body.note },
        body.idempotencyKey,
        body.expectedTotal,
      ),
    );
    if (result.created) await this.notifications.notifyCustomerOrderPlaced(result.order);
    return { created: result.created, order: serializeOrder(result.order) };
  }

  @Get('orders')
  async listOrders(@WebAppUserAuth() auth: WebAppAuth, @Query() query: PageQueryDto) {
    const page = await this.orders.listForUser(auth.user.id, query.page ?? 0, ORDERS_PAGE_SIZE);
    return { page: page.page, pageCount: page.pageCount, total: page.total, items: page.items.map(serializeOrderSummary) };
  }

  @Get('orders/:id')
  async getOrder(@WebAppUserAuth() auth: WebAppAuth, @Param('id', new ParseUUIDPipe()) id: string) {
    return serializeOrder(await this.orders.getForUser(auth.user.id, id));
  }
}
