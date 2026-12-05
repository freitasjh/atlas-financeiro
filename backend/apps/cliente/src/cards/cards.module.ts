import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { CardsController, InvoicesController } from './cards.controller';
import { CardsService } from './cards.service';

@Module({
  imports: [
    AuthModule,
    // Conexão SOMENTE nomeada: mesma forma dos módulos accounts/transactions,
    // sem banco `default` e sem fallback de conexão.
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
  controllers: [CardsController, InvoicesController],
  providers: [CardsService],
})
export class CardsModule {}
