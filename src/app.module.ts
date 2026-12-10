import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { BotModule } from './bot/bot.module';
import { CommonModule } from './common/common.module';
import { buildLoggerParams } from './common/utils/logger.config';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';
import { WebAppModule } from './webapp/webapp.module';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRoot(
      buildLoggerParams(process.env.LOG_LEVEL ?? 'info', (process.env.NODE_ENV ?? 'development') === 'development'),
    ),
    DatabaseModule,
    CommonModule,
    BotModule,
    WebAppModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
