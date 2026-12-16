import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from '../auth/public';
import { DatabaseModule } from '../database/database.module';
import { SupabaseAuthAdapter } from './adapters/auth/supabase-auth.adapter';
import { AdminInvitesController } from './adapters/http/admin-invites.controller';
import { InviteThrottleGuard } from './adapters/http/invite-throttle.guard';
import { PgAdminInviteRepository } from './adapters/pg/admin-invites.repository';
import { ADMIN_AUTH_PORT, ADMIN_INVITE_REPOSITORY } from './adapters/tokens';
import { AdminInvitesUseCases } from './application/admin-invites.usecases';
import type { AdminAuthPort, AdminInviteRepository } from './domain/ports';
import { AdminInvitesFacade } from './public/admin-invites.facade';

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule],
  controllers: [AdminInvitesController],
  providers: [
    PgAdminInviteRepository,
    SupabaseAuthAdapter,
    InviteThrottleGuard,
    { provide: ADMIN_INVITE_REPOSITORY, useExisting: PgAdminInviteRepository },
    { provide: ADMIN_AUTH_PORT, useExisting: SupabaseAuthAdapter },
    {
      provide: AdminInvitesFacade,
      inject: [ADMIN_INVITE_REPOSITORY, ADMIN_AUTH_PORT],
      useFactory: (invites: AdminInviteRepository, auth: AdminAuthPort) =>
        new AdminInvitesFacade(new AdminInvitesUseCases(invites, auth)),
    },
  ],
  exports: [AdminInvitesFacade],
})
export class AdminInvitesModule {}
