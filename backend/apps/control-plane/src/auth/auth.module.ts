import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DatabaseModule } from '../database/database.module';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { DatabaseSessionStore } from './database-session-store';
import { JWT_KEYRING, buildJwtKeyring } from './jwt-keyring';
import { RolesGuard } from './roles.guard';
import { ACCESS_TOKEN_ISSUER, OperatorTokenIssuer } from './token-issuer';
import { SESSION_STORE } from './session-store';

@Module({
  imports: [ConfigModule, DatabaseModule],
  controllers: [AuthController],
  providers: [
    AuthGuard,
    RolesGuard,
    DatabaseSessionStore,
    { provide: SESSION_STORE, useExisting: DatabaseSessionStore },
    {
      provide: JWT_KEYRING,
      inject: [ConfigService],
      useFactory: buildJwtKeyring,
    },
    {
      provide: ACCESS_TOKEN_ISSUER,
      inject: [JWT_KEYRING],
      useFactory: (keyring: ReturnType<typeof buildJwtKeyring>) =>
        new OperatorTokenIssuer(keyring),
    },
  ],
  exports: [AuthGuard, RolesGuard, SESSION_STORE, ACCESS_TOKEN_ISSUER, JWT_KEYRING],
})
export class AuthModule {}
