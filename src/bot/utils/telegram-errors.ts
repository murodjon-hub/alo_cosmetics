import { TelegramError } from 'telegraf';

const description = (err: unknown): string =>
  err instanceof TelegramError ? (err.description ?? err.message ?? '') : '';

/** Editing a message with identical content — harmless. */
export const isNotModified = (err: unknown): boolean => /message is not modified/i.test(description(err));

/** The user blocked the bot or deleted their account. */
export const isUserUnreachable = (err: unknown): boolean =>
  err instanceof TelegramError &&
  (err.code === 403 || /chat not found|user is deactivated|bot was blocked/i.test(description(err)));

/** Callback query too old / already answered — harmless. */
export const isStaleCallback = (err: unknown): boolean =>
  /query is too old|query ID is invalid/i.test(description(err));

export const isTelegramError = (err: unknown): err is TelegramError => err instanceof TelegramError;
