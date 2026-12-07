import { generateKeyPairSync } from 'node:crypto';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { JwtKeyring } from '../../src/auth/jwt-keyring';

export interface TestEnv {
  privateKey: string;
  issuer: string;
  audience: string;
  kid: string;
}

export function configureEnv(): TestEnv {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  process.env.CONTROL_PLANE_DATABASE_URL = 'env-injetada-pelo-teste';
  delete process.env.CONTROL_PLANE_JWT_KEYS;
  delete process.env.CONTROL_PLANE_JWT_ACTIVE_KID;
  process.env.CONTROL_PLANE_JWT_SECRET = pem;
  process.env.CONTROL_PLANE_JWT_ISSUER = 'https://issuer.test/control-plane';
  process.env.CONTROL_PLANE_JWT_AUDIENCE = 'atlas-control-plane';
  return {
    privateKey: pem,
    issuer: process.env.CONTROL_PLANE_JWT_ISSUER,
    audience: process.env.CONTROL_PLANE_JWT_AUDIENCE,
    kid: 'legacy',
  };
}

export function testKeyring(
  env: TestEnv,
  keys?: Record<string, string>,
  activeKid?: string,
): JwtKeyring {
  const map = keys ?? { [env.kid]: env.privateKey };
  return {
    algorithm: 'ES256',
    issuer: env.issuer,
    audience: env.audience,
    context: 'control-plane',
    keys: new Map(Object.entries(map)),
    activeKid: activeKid ?? env.kid,
  };
}

export function signToken(
  env: TestEnv,
  claims: Record<string, unknown>,
  options: {
    issuer?: string;
    audience?: string;
    expiresIn?: string;
    algorithm?: 'ES256' | 'HS256';
    secret?: string;
    kid?: string;
    privateKey?: string;
  } = {},
): string {
  const service = options.algorithm === 'HS256'
    ? new JwtService({
        secret: options.secret ?? 'a'.repeat(32),
        signOptions: {
          algorithm: 'HS256',
          issuer: options.issuer ?? env.issuer,
          audience: options.audience ?? env.audience,
          expiresIn: (options.expiresIn ?? '5m') as never,
        },
      })
    : new JwtService({
        privateKey: options.privateKey ?? env.privateKey,
        signOptions: {
          algorithm: 'ES256',
          keyid: options.kid ?? env.kid,
          issuer: options.issuer ?? env.issuer,
          audience: options.audience ?? env.audience,
          expiresIn: (options.expiresIn ?? '5m') as never,
        },
      });
  return service.sign({ context: 'control-plane', ...claims });
}

export function unsignedToken(claims: Record<string, unknown>): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.`;
}

export interface TestOverride {
  token: string | symbol | Function;
  value: unknown;
}

export async function createTestApp(
  AppModule: any,
  dbToken: string,
  dbValue: unknown,
  overrides: readonly TestOverride[] = [],
): Promise<INestApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(dbToken)
    .useValue(dbValue);
  for (const override of overrides) {
    builder = builder.overrideProvider(override.token).useValue(override.value);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.init();
  return app;
}
