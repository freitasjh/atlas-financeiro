import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [
    AuthModule,
    // Conexão SOMENTE nomeada: reusa `CLIENTE_DB`, sem `default` e sem fallback.
    DrizzleModule.forRootAsync({
      name: CLIENTE_DB,
      imports: [DatabaseModule],
      inject: [CLIENTE_DB],
      useFactory: (named: NamedDatabase) => ({
        db: named.db,
        autoCloseConnection: false,
      }),
    }),
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
