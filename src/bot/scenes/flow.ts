import { Injectable } from '@nestjs/common';
import type { Contact } from 'telegraf/types';
import { BotContext, FlowId, FlowState } from '../bot.types';

/**
 * A "scene": a multi-step dialogue whose state lives in ctx.session.flow (persisted in
 * PostgreSQL). Scenes receive the free-form input (text / contact / photo) while active;
 * inline buttons are handled by ordinary bot.action() handlers that check the active flow.
 */
export interface Scene {
  readonly id: FlowId;
  /** Admin scenes are re-checked against AdminPolicy before every input. */
  readonly adminOnly: boolean;
  onText(ctx: BotContext, text: string): Promise<void>;
  onContact?(ctx: BotContext, contact: Contact): Promise<void>;
  onPhoto?(ctx: BotContext, fileId: string): Promise<void>;
  /** Called when the user cancels; should restore the proper menu. */
  onCancel(ctx: BotContext): Promise<void>;
}

export function startFlow(ctx: BotContext, id: FlowId, step: string, data: Record<string, unknown> = {}): void {
  ctx.session.flow = { id, step, data };
}

export function setStep(ctx: BotContext, step: string, patch: Record<string, unknown> = {}): void {
  const flow = ctx.session.flow;
  if (!flow) return;
  ctx.session.flow = { ...flow, step, data: { ...flow.data, ...patch } };
}

export function endFlow(ctx: BotContext): void {
  delete ctx.session.flow;
}

/** Returns the active flow when it matches `id` (and optionally `step`). */
export function activeFlow(ctx: BotContext, id: FlowId, step?: string): FlowState | undefined {
  const flow = ctx.session.flow;
  if (!flow || flow.id !== id) return undefined;
  if (step !== undefined && flow.step !== step) return undefined;
  return flow;
}

@Injectable()
export class SceneRegistry {
  private readonly scenes = new Map<FlowId, Scene>();

  register(scene: Scene): void {
    this.scenes.set(scene.id, scene);
  }

  get(id: FlowId): Scene | undefined {
    return this.scenes.get(id);
  }
}
