import { Module } from '@nestjs/common';
import { AdminSettingsService } from './admin-settings.service';

/**
 * Admin-only services that do not belong to a single domain module.
 * Domain admin operations (products, categories, orders, customers) live in their own
 * services and enforce AdminPolicy themselves.
 */
@Module({
  providers: [AdminSettingsService],
  exports: [AdminSettingsService],
})
export class AdminModule {}
