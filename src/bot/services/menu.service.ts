import { Injectable } from '@nestjs/common';
import { escapeHtml } from '../../common/utils/html';
import { AppConfigService } from '../../config/app-config.service';
import { BotContext } from '../bot.types';
import { T } from '../i18n/uz';
import { TA } from '../i18n/uz-admin';
import { adminMainMenu } from '../keyboards/admin.keyboards';
import { customerMainMenu } from '../keyboards/customer.keyboards';
import { replyWithKeyboard } from '../utils/render';

/** Sends the reply-keyboard menus (customer / admin). */
@Injectable()
export class MenuService {
  constructor(private readonly config: AppConfigService) {}

  async welcome(ctx: BotContext): Promise<void> {
    const name = escapeHtml(ctx.from?.first_name ?? 'mehmon');
    await replyWithKeyboard(ctx, T.welcome(name, escapeHtml(this.config.shop.name)), customerMainMenu(ctx.auth.isAdmin));
    const url = this.config.webAppUrl;
    if (url) {
      await ctx.reply('🛍 Do\'konni ilovada ochish:', {
        reply_markup: { inline_keyboard: [[{ text: '🛍 Do\'konni ochish', web_app: { url } }]] },
      });
    }
  }

  async customerMenu(ctx: BotContext, text: string = T.mainMenu): Promise<void> {
    await replyWithKeyboard(ctx, text, customerMainMenu(ctx.auth.isAdmin));
  }

  async adminMenu(ctx: BotContext, text: string = TA.welcome): Promise<void> {
    await replyWithKeyboard(ctx, text, adminMainMenu());
    const url = this.config.webAppUrl;
    if (url && text === TA.welcome) {
      const adminUrl = new URL('admin.html', url.endsWith('/') ? url : `${url}/`).toString();
      await ctx.reply('🖥 Admin panelni ilovada ochish:', {
        reply_markup: { inline_keyboard: [[{ text: '🖥 Admin panel', web_app: { url: adminUrl } }]] },
      });
    }
  }

  /** Menu matching the user's role — used after a dialogue finishes or is cancelled. */
  async menuFor(ctx: BotContext, text: string, admin: boolean): Promise<void> {
    if (admin && ctx.auth.isAdmin) await this.adminMenu(ctx, text);
    else await this.customerMenu(ctx, text);
  }
}
