import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';

@Module({
  imports: [
    AuthModule,
    // Conexão SOMENTE nomeada (RF-10 §9.4): reusa o provider CLIENTE_DB,
    // sem banco `default` e sem URL genérica de banco.
    DrizzleModule.forRootAsync({
      name: CLIENTE_DB,
      imports: [DatabaseModule],
      inject: [CLIENTE_DB],
      // Sem fallback: `NamedDatabase.db` é obrigatório. Provider ausente ou
      // sem `db` falha no boot (DI/DrizzleModule), nunca degrada para `{}`.
      useFactory: (named: NamedDatabase) => ({
        db: named.db,
        autoCloseConnection: false,
      }),
    }),
  ],
  controllers: [AccountsController],
  providers: [AccountsService],
})
export class AccountsModule {}
