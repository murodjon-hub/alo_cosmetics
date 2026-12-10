import { Module, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { BotModule } from '../bot/bot.module';
import { ApiExceptionFilter } from '../common/filters/http-exception.filter';
import { CartModule } from '../modules/cart/cart.module';
import { CategoriesModule } from '../modules/categories/categories.module';
import { OrdersModule } from '../modules/orders/orders.module';
import { ProductsModule } from '../modules/products/products.module';
import { UsersModule } from '../modules/users/users.module';
import { StatisticsModule } from '../modules/statistics/statistics.module';
import { AdminController } from './admin.controller';
import { CustomerController } from './customer.controller';
import { ShopController } from './shop.controller';
import { TelegramFileService } from './telegram-file.service';
import { WebAppAdminGuard } from './webapp-admin.guard';
import { WebAppAuthGuard } from './webapp-auth.guard';

/** Telegram Mini App: JSON API under /api (static UI is served from /app by main.ts). */
@Module({
  imports: [BotModule, UsersModule, CategoriesModule, ProductsModule, CartModule, OrdersModule, StatisticsModule],
  controllers: [ShopController, CustomerController, AdminController],
  providers: [
    WebAppAuthGuard,
    WebAppAdminGuard,
    TelegramFileService,
    { provide: APP_PIPE, useValue: new ValidationPipe({ whitelist: true, transform: true, forbidUnknownValues: false }) },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
})
export class WebAppModule {}
