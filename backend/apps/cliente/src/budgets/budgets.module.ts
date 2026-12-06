import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { BudgetsController } from './budgets.controller';
import { BudgetsService } from './budgets.service';

@Module({
  imports: [
    AuthModule,
    // Conexão SOMENTE nomeada: reusa `CLIENTE_DB`, sem banco `default`.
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
  controllers: [BudgetsController],
  providers: [BudgetsService],
})
export class BudgetsModule {}
