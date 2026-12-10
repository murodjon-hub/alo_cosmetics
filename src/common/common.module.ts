import { Global, Module } from '@nestjs/common';
import { AdminPolicy } from './guards/admin-policy.service';

@Global()
@Module({
  providers: [AdminPolicy],
  exports: [AdminPolicy],
})
export class CommonModule {}
