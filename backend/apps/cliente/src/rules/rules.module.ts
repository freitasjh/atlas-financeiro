import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { RulesController } from './adapters/http/rules.controller';
import { PgRulesRepository } from './adapters/pg/rules.repository';
import { RULES_READ_PORT } from './adapters/tokens';
import { ListRulesUseCase } from './application/list-rules.usecase';
import type { RulesReadPort } from './domain/ports';
import { RulesFacade } from './public/rules.facade';

@Module({
  imports: [
    AuthModule,
    // Conexão SOMENTE nomeada: reusa o provider CLIENTE_DB, sem banco
    // `default` e sem URL genérica. Provider ausente falha no boot.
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
  controllers: [RulesController],
  providers: [
    PgRulesRepository,
    { provide: RULES_READ_PORT, useExisting: PgRulesRepository },
    {
      provide: RulesFacade,
      inject: [RULES_READ_PORT],
      useFactory: (port: RulesReadPort) => new RulesFacade(new ListRulesUseCase(port)),
    },
  ],
  exports: [RulesFacade],
})
export class RulesModule {}
