import { Module } from '@nestjs/common';
import { Telegraf } from 'telegraf';
import { AppConfigService } from '../config/app-config.service';
import { AdminModule } from '../modules/admin/admin.module';
import { CartModule } from '../modules/cart/cart.module';
import { CategoriesModule } from '../modules/categories/categories.module';
import { OrdersModule } from '../modules/orders/orders.module';
import { ProductsModule } from '../modules/products/products.module';
import { StatisticsModule } from '../modules/statistics/statistics.module';
import { UsersModule } from '../modules/users/users.module';
import { TELEGRAF_BOT } from './bot.constants';
import { BotService } from './bot.service';
import { BotContext } from './bot.types';
import { BotUpdate } from './bot.update';
import {
  AdminCategoriesHandler,
  AdminCategoryCreateScene,
  AdminCategoryRenameScene,
} from './handlers/admin/admin-categories.handler';
import { AdminMiscHandler } from './handlers/admin/admin-misc.handler';
import { AdminOrdersHandler } from './handlers/admin/admin-orders.handler';
import { AdminProductsHandler } from './handlers/admin/admin-products.handler';
import { CartHandler } from './handlers/cart.handler';
import { CatalogHandler } from './handlers/catalog.handler';
import { CustomerOrdersHandler } from './handlers/orders.handler';
import { AdminProductCreateScene } from './scenes/admin-product-create.scene';
import { AdminProductEditScene } from './scenes/admin-product-edit.scene';
import { CheckoutScene } from './scenes/checkout.scene';
import { SceneRegistry } from './scenes/flow';
import { SearchScene } from './scenes/search.scene';
import { AdminProductPresenter } from './services/admin-product.presenter';
import { MenuService } from './services/menu.service';
import { NotificationService } from './services/notification.service';
import { RateLimitService } from './services/rate-limit.service';

@Module({
  imports: [
    UsersModule,
    CategoriesModule,
    ProductsModule,
    CartModule,
    OrdersModule,
    StatisticsModule,
    AdminModule,
  ],
  providers: [
    {
      provide: TELEGRAF_BOT,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) =>
        new Telegraf<BotContext>(config.botToken, { handlerTimeout: 30_000 }),
    },
    BotService,
    BotUpdate,
    SceneRegistry,
    MenuService,
    RateLimitService,
    NotificationService,
    AdminProductPresenter,
    // customer
    CatalogHandler,
    CartHandler,
    CustomerOrdersHandler,
    CheckoutScene,
    SearchScene,
    // admin
    AdminOrdersHandler,
    AdminProductsHandler,
    AdminProductCreateScene,
    AdminProductEditScene,
    AdminCategoriesHandler,
    AdminCategoryCreateScene,
    AdminCategoryRenameScene,
    AdminMiscHandler,
  ],
  exports: [BotService, TELEGRAF_BOT, RateLimitService, NotificationService],
})
export class BotModule {}
