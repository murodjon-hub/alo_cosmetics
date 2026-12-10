import { User } from '@prisma/client';
import { Context } from 'telegraf';
import { Actor } from '../common/guards/admin-policy.service';

export type FlowId =
  | 'checkout'
  | 'search'
  | 'adminProductCreate'
  | 'adminProductEdit'
  | 'adminCategoryCreate'
  | 'adminCategoryRename'
  | 'adminOrderCancel';

/** Active multi-step dialogue ("scene"). Must stay JSON-serialisable (stored in PostgreSQL). */
export interface FlowState {
  id: FlowId;
  step: string;
  data: Record<string, unknown>;
}

/** Where "⬅️ Orqaga" on a product card returns to. */
export type CatalogNav =
  | { kind: 'category'; categoryId: string; page: number }
  | { kind: 'search'; query: string; page: number };

export interface SessionData {
  flow?: FlowState;
  nav?: CatalogNav;
  /** Admin product list context for back navigation. */
  adminProductsNav?: { page: number; categoryId?: string };
  /** Admin order list context for back navigation. */
  adminOrdersNav?: { filter: string; page: number };
}

export interface BotState {
  user: User;
  actor: Actor;
  isAdmin: boolean;
}

export interface BotContext extends Context {
  session: SessionData;
  /** Set by authMiddleware for every update that reaches the handlers. */
  auth: BotState;
}
