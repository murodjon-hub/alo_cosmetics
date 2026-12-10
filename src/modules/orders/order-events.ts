import { Injectable, Logger } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import type { OrderDetails } from './orders.service';

export interface OrderCreatedEvent {
  order: OrderDetails;
}

export interface OrderStatusChangedEvent {
  order: OrderDetails;
  from: OrderStatus;
  to: OrderStatus;
  changedByUserId: string;
}

type Listener<T> = (event: T) => Promise<void> | void;

/**
 * In-process domain events, emitted only AFTER the database transaction commits.
 * Listeners (e.g. Telegram notifications) must never break the business operation,
 * so their errors are caught and logged here.
 */
@Injectable()
export class OrderEvents {
  private readonly logger = new Logger(OrderEvents.name);
  private readonly created: Listener<OrderCreatedEvent>[] = [];
  private readonly statusChanged: Listener<OrderStatusChangedEvent>[] = [];

  onCreated(listener: Listener<OrderCreatedEvent>): void {
    this.created.push(listener);
  }

  onStatusChanged(listener: Listener<OrderStatusChangedEvent>): void {
    this.statusChanged.push(listener);
  }

  async emitCreated(event: OrderCreatedEvent): Promise<void> {
    await this.dispatch(this.created, event, 'order.created');
  }

  async emitStatusChanged(event: OrderStatusChangedEvent): Promise<void> {
    await this.dispatch(this.statusChanged, event, 'order.statusChanged');
  }

  private async dispatch<T>(listeners: Listener<T>[], event: T, name: string): Promise<void> {
    await Promise.all(
      listeners.map(async (listener) => {
        try {
          await listener(event);
        } catch (err) {
          this.logger.error({ err, event: name }, 'Order event listener failed');
        }
      }),
    );
  }
}
