import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module';
import { ContractsModule } from './contracts/contracts.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { OperatorAuthModule } from './operator-auth/operator-auth.module';
import { AdminReadsModule } from './admin-reads/admin-reads.module';
import { AdminWritesModule } from './admin-writes/admin-writes.module';
import { AdminInvitesModule } from './admin-invites/admin-invites.module';

@Module({
  imports: [
    ConfigModule.forRoot({ ignoreEnvFile: true }),
    DatabaseModule,
    AuthModule,
    OperatorAuthModule,
    AdminReadsModule,
    AdminWritesModule,
    AdminInvitesModule,
    HealthModule,
    ContractsModule,
  ],
  controllers: [],
  providers: [],
  exports: [],
})
export class AppModule {}
