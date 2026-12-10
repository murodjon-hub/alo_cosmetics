import { Injectable } from '@nestjs/common';
import { AppConfigService } from '../../../config/app-config.service';
import { AdminSettingsService } from '../../../modules/admin/admin-settings.service';
import { StatisticsService } from '../../../modules/statistics/statistics.service';
import { UsersService } from '../../../modules/users/users.service';
import { BotContext } from '../../bot.types';
import { RX } from '../../callbacks';
import { TA } from '../../i18n/uz-admin';
import { adminCustomerKeyboard, adminCustomersKeyboard, statsKeyboard } from '../../keyboards/admin.keyboards';
import { adminOnly } from '../../middleware/bot.middleware';
import { render } from '../../utils/render';
import { customerText, settingsText, statsText } from '../../views/admin.view';
import { Bot, BotHandler, matchOf } from '../handler.types';

/** Customers, statistics and settings screens. */
@Injectable()
export class AdminMiscHandler implements BotHandler {
  constructor(
    private readonly users: UsersService,
    private readonly statistics: StatisticsService,
    private readonly settings: AdminSettingsService,
    private readonly config: AppConfigService,
  ) {}

  register(bot: Bot): void {
    bot.action(RX.aCustomers, adminOnly((ctx) => this.showCustomers(ctx, Number(matchOf(ctx)[1]))));
    bot.action(RX.aCustomer, adminOnly((ctx) => this.showCustomer(ctx, matchOf(ctx)[1])));
    bot.action(RX.aStats, adminOnly((ctx) => this.showStats(ctx)));
    bot.action(RX.aSettings, adminOnly((ctx) => this.showSettings(ctx)));
  }

  async showCustomers(ctx: BotContext, page: number): Promise<void> {
    const result = await this.users.listCustomers(ctx.auth.actor, page, this.config.pageSize);
    const title = TA.customersTitle(result.page + 1, result.pageCount, result.total);
    await render(ctx, {
      text: result.total === 0 ? `${title}\n\n${TA.noCustomers}` : title,
      keyboard: adminCustomersKeyboard(result),
    });
  }

  private async showCustomer(ctx: BotContext, userId: string): Promise<void> {
    const summary = await this.users.getCustomer(ctx.auth.actor, userId);
    await render(ctx, { text: customerText(summary, this.config.currency), keyboard: adminCustomerKeyboard() });
  }

  async showStats(ctx: BotContext): Promise<void> {
    const overview = await this.statistics.overview(ctx.auth.actor);
    await render(ctx, { text: statsText(overview, this.config.currency), keyboard: statsKeyboard() });
  }

  async showSettings(ctx: BotContext): Promise<void> {
    await render(ctx, { text: settingsText(this.settings.snapshot(ctx.auth.actor)) });
  }
}
