import { Markup } from 'telegraf';
import type { InlineKeyboardButton, InlineKeyboardMarkup, ReplyKeyboardRemove } from 'telegraf/types';
import { truncate } from '../../common/utils/html';
import { Page } from '../../common/utils/pagination';
import { CB } from '../callbacks';
import { BTN } from '../i18n/uz';

export type Row = InlineKeyboardButton[];

export const btn = (text: string, data: string): InlineKeyboardButton =>
  Markup.button.callback(truncate(text, 60), data);

export const inline = (rows: Row[]): InlineKeyboardMarkup => ({ inline_keyboard: rows.filter((r) => r.length > 0) });

/** "◀️  2/5  ▶️" row; empty when everything fits on one page. */
export function paginationRow(page: Page<unknown>, makeData: (page: number) => string): Row {
  if (page.pageCount <= 1) return [];
  const row: Row = [];
  row.push(page.page > 0 ? btn(BTN.prev, makeData(page.page - 1)) : btn(' ', CB.noop));
  row.push(btn(`${page.page + 1}/${page.pageCount}`, CB.noop));
  row.push(page.page < page.pageCount - 1 ? btn(BTN.next, makeData(page.page + 1)) : btn(' ', CB.noop));
  return row;
}

/** Reply keyboard shown during multi-step input: optional extra buttons + cancel. */
export function inputKeyboard(extra: string[] = []): ReturnType<typeof Markup.keyboard> {
  return Markup.keyboard([...extra.map((t) => [t]), [BTN.cancel]]).resize();
}

export const removeKeyboard = (): ReplyKeyboardRemove => ({ remove_keyboard: true });
