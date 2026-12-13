import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from '../auth/public';
import { DatabaseModule } from '../database/database.module';
import { AdminWritesController } from './adapters/http/admin-writes.controller';
import { PgAdminWriteRepository } from './adapters/pg/admin-writes.repository';
import { ADMIN_WRITE_REPOSITORY } from './adapters/tokens';
import { AdminWritesUseCases } from './application/admin-writes.usecases';
import type { AdminWriteRepository } from './domain/ports';
import { AdminWritesFacade } from './public/admin-writes.facade';

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule],
  controllers: [AdminWritesController],
  providers: [
    PgAdminWriteRepository,
    { provide: ADMIN_WRITE_REPOSITORY, useExisting: PgAdminWriteRepository },
    {
      provide: AdminWritesFacade,
      inject: [ADMIN_WRITE_REPOSITORY],
      useFactory: (writes: AdminWriteRepository) =>
        new AdminWritesFacade(new AdminWritesUseCases(writes)),
    },
  ],
  exports: [AdminWritesFacade],
})
export class AdminWritesModule {}
