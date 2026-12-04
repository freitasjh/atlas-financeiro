import { Module } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';

@Module({
  imports: [
    AuthModule,
    // Conexão SOMENTE nomeada (NFR-02/NFR-05): reusa o provider CLIENTE_DB,
    // sem banco `default` e sem URL genérica. Sem fallback: `NamedDatabase.db`
    // é obrigatório; provider ausente/sem `db` falha no boot.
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
  controllers: [CategoriesController],
  providers: [CategoriesService],
})
export class CategoriesModule {}
