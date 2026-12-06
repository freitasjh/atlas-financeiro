import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../database/database.module';
import { CLIENTE_DB, type NamedDatabase } from '../database/database.tokens';
import { AuthController } from './auth.controller';
import { AuthFlowsProtectedController, AuthFlowsPublicController } from './auth-flows.controller';
import { AuthGuard } from './auth.guard';
import { DatabaseSessionStore } from './database-session-store';
import { DELIVERY_PORT, HarnessDeliveryAdapter } from './delivery.port';
import { INVITE_RESOLVER, SupabaseInviteResolver } from './invite-resolver.port';
import { LOGIN_THROTTLE, createLoginThrottle } from './login-throttle';
import { PasswordChangeService } from './password-change.service';
import { PublicAuthController } from './public-auth.controller';
import { RecoveryService } from './recovery.service';
import { SignupService } from './signup.service';
import { RefreshService } from './refresh-service';
import { RolesGuard } from './roles.guard';
import { SecurityLogger } from './security-logger';
import { SESSION_STORE } from './session-store';

@Module({
  imports: [ConfigModule, DatabaseModule],
  controllers: [
    AuthController,
    PublicAuthController,
    AuthFlowsPublicController,
    AuthFlowsProtectedController,
  ],
  providers: [
    AuthGuard,
    RolesGuard,
    SecurityLogger,
    SignupService,
    RecoveryService,
    PasswordChangeService,
    { provide: INVITE_RESOLVER, useClass: SupabaseInviteResolver },
    { provide: DELIVERY_PORT, useClass: HarnessDeliveryAdapter },
    { provide: SESSION_STORE, useClass: DatabaseSessionStore },
    { provide: LOGIN_THROTTLE, useFactory: () => createLoginThrottle() },
    {
      provide: RefreshService,
      inject: [CLIENTE_DB, SecurityLogger],
      useFactory: (db: NamedDatabase, security: SecurityLogger) =>
        new RefreshService(db.pool, security),
    },
  ],
  // Exporta as dependências do AuthGuard que ele resolve no módulo que usa
  // `@UseGuards(AuthGuard)` (ex.: AccountsModule). Fonte única — não duplicar
  // ConfigModule/SecurityLogger nos módulos consumidores.
  exports: [AuthGuard, RolesGuard, SESSION_STORE, SecurityLogger, ConfigModule],
})
export class AuthModule {}
