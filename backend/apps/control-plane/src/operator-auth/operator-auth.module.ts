import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import {
  ACCESS_TOKEN_ISSUER,
  AuthModule,
  SESSION_STORE,
  type AccessTokenIssuerPort,
  type SessionStore,
} from '../auth/public';
import { DatabaseModule } from '../database/database.module';
import { AesGcmTotpCipher } from './adapters/mfa-secret.cipher';
import { PgMfaRepository } from './adapters/mfa.repository';
import { PgOperatorRepository } from './adapters/operator.repository';
import { TransitionalPasswordVerifier } from './adapters/password-transition.adapter';
import { PgRefreshRepository } from './adapters/refresh.repository';
import {
  LoginThrottle,
  SystemClock,
  buildAuthTtlConfig,
} from './adapters/runtime.adapters';
import {
  ACCESS_REVOCATION,
  ACCESS_TOKEN_ISSUER_PORT,
  AUTH_TTL_CONFIG,
  CLOCK,
  LOGIN_THROTTLE,
  MFA_REPOSITORY,
  OPERATOR_REPOSITORY,
  PASSWORD_VERIFIER,
  REFRESH_REPOSITORY,
  TOTP_CIPHER,
} from './adapters/tokens';
import { OperatorAuthController } from './adapters/http/operator-auth.controller';
import { LoginOperatorUseCase } from './application/login-operator.usecase';
import { LogoutOperatorUseCase, type AccessRevocationPort } from './application/logout-operator.usecase';
import {
  ChallengeMfaUseCase,
  EnrollMfaUseCase,
  ListMfaFactorsUseCase,
  UnenrollMfaUseCase,
  VerifyMfaUseCase,
} from './application/mfa.usecases';
import { ReadOperatorSessionUseCase } from './application/read-operator-session.usecase';
import { RefreshOperatorUseCase } from './application/refresh-operator.usecase';
import type {
  AccessTokenIssuer,
  AuthTtlConfig,
  Clock,
  LoginThrottlePort,
  MfaRepository,
  OperatorRepository,
  PasswordVerifier,
  RefreshRepository,
  TotpCipher,
} from './domain/ports';
import { OperatorAuthFacade } from './public/operator-auth.facade';

@Module({
  imports: [ConfigModule, DatabaseModule, AuthModule],
  controllers: [OperatorAuthController],
  providers: [
    PgOperatorRepository,
    PgRefreshRepository,
    PgMfaRepository,
    TransitionalPasswordVerifier,
    AesGcmTotpCipher,
    SystemClock,
    LoginThrottle,
    { provide: OPERATOR_REPOSITORY, useExisting: PgOperatorRepository },
    { provide: REFRESH_REPOSITORY, useExisting: PgRefreshRepository },
    { provide: MFA_REPOSITORY, useExisting: PgMfaRepository },
    { provide: PASSWORD_VERIFIER, useExisting: TransitionalPasswordVerifier },
    { provide: TOTP_CIPHER, useExisting: AesGcmTotpCipher },
    { provide: CLOCK, useExisting: SystemClock },
    { provide: LOGIN_THROTTLE, useExisting: LoginThrottle },
    {
      provide: AUTH_TTL_CONFIG,
      inject: [ConfigService],
      useFactory: buildAuthTtlConfig,
    },
    {
      provide: ACCESS_TOKEN_ISSUER_PORT,
      inject: [ACCESS_TOKEN_ISSUER],
      useFactory: (issuer: AccessTokenIssuerPort) => issuer,
    },
    {
      provide: ACCESS_REVOCATION,
      inject: [SESSION_STORE],
      useFactory: (sessions: SessionStore): AccessRevocationPort => sessions,
    },
    {
      provide: OperatorAuthFacade,
      inject: [
        OPERATOR_REPOSITORY,
        PASSWORD_VERIFIER,
        REFRESH_REPOSITORY,
        ACCESS_TOKEN_ISSUER_PORT,
        AUTH_TTL_CONFIG,
        MFA_REPOSITORY,
        TOTP_CIPHER,
        CLOCK,
        LOGIN_THROTTLE,
        ACCESS_REVOCATION,
      ],
      useFactory: (
        operators: OperatorRepository,
        passwords: PasswordVerifier,
        refresh: RefreshRepository,
        tokens: AccessTokenIssuer,
        ttl: AuthTtlConfig,
        mfa: MfaRepository,
        cipher: TotpCipher,
        clock: Clock,
        throttle: LoginThrottlePort,
        revocations: AccessRevocationPort,
      ) =>
        new OperatorAuthFacade({
          login: new LoginOperatorUseCase(operators, passwords, refresh, tokens, ttl),
          refresh: new RefreshOperatorUseCase(refresh, tokens, ttl),
          logout: new LogoutOperatorUseCase(refresh, revocations),
          session: new ReadOperatorSessionUseCase(operators, refresh),
          listFactors: new ListMfaFactorsUseCase(mfa),
          enroll: new EnrollMfaUseCase(mfa, cipher),
          challenge: new ChallengeMfaUseCase(mfa, ttl),
          verify: new VerifyMfaUseCase(mfa, cipher, clock, refresh),
          unenroll: new UnenrollMfaUseCase(mfa),
          throttle,
        }),
    },
  ],
  exports: [OperatorAuthFacade],
})
export class OperatorAuthModule {}
