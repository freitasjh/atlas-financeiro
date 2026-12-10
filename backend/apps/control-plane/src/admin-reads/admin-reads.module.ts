import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from '../auth/public';
import { DatabaseModule } from '../database/database.module';
import { AdminReadsController } from './adapters/http/admin-reads.controller';
import { PgAdminReadRepository } from './adapters/pg/admin-reads.repository';
import { ADMIN_READ_REPOSITORY } from './adapters/tokens';
import { AdminReadsUseCases } from './application/admin-reads.usecases';
import type { AdminReadRepository } from './domain/ports';
import { AdminReadsFacade } from './public/admin-reads.facade';

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule],
  controllers: [AdminReadsController],
  providers: [
    PgAdminReadRepository,
    { provide: ADMIN_READ_REPOSITORY, useExisting: PgAdminReadRepository },
    {
      provide: AdminReadsFacade,
      inject: [ADMIN_READ_REPOSITORY],
      useFactory: (reads: AdminReadRepository) =>
        new AdminReadsFacade(new AdminReadsUseCases(reads)),
    },
  ],
  exports: [AdminReadsFacade],
})
export class AdminReadsModule {}
