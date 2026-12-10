import { Module } from '@nestjs/common';
import { OrderEvents } from './order-events';
import { OrdersService } from './orders.service';

@Module({
  providers: [OrdersService, OrderEvents],
  exports: [OrdersService, OrderEvents],
})
export class OrdersModule {}
