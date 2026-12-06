import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module.js';
import { configureApp } from '../../src/app.setup.js';
import { PrismaService } from '../../src/prisma/prisma.service.js';
import { resolveTestDatabaseUrl } from './db.js';

export interface TestApp {
  app: INestApplication<App>;
  /** supertest agent bound to the running HTTP server. */
  http: ReturnType<typeof request>;
  prisma: PrismaService;
  /** Global prefix with slashes, e.g. `/api/v1`. */
  prefix: string;
}

/**
 * The app's Prisma client, pinned to the test database. Overriding the
 * provider (instead of only setting `process.env`) means the suite cannot talk
 * to the application database even if `.env` were re-read after this point.
 */
class TestPrismaService extends PrismaService {
  constructor() {
    super({ datasourceUrl: resolveTestDatabaseUrl() });
  }
}

/**
 * Boots the real `AppModule` through the production HTTP pipeline
 * (`configureApp`), so guards, the strict ValidationPipe, the error filter and
 * the response envelope are the ones under test — not a simplified app.
 *
 * Cron jobs from `JobsModule` are registered on init; every job runs on a
 * one-minute-or-longer cadence, so a suite that finishes inside that window is
 * never touched by them.
 */
export async function createTestApp(): Promise<TestApp> {
  const url = resolveTestDatabaseUrl();
  process.env.NODE_ENV = 'test';
  // Set before the module (and therefore ConfigModule) is created: existing
  // process.env keys always win over the values loaded from `.env`.
  process.env.DATABASE_URL = url;
  process.env.DIRECT_URL = url;

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useClass(TestPrismaService)
    .compile();

  // Mirrors main.ts: rawBody is kept as a diagnostic affordance only. The Paymob
  // callback is authenticated over the concatenated VALUES of its transaction
  // fields read from the parsed body, so nothing here depends on the raw bytes.
  const app = moduleRef.createNestApplication({ rawBody: true, logger: false });
  configureApp(app as unknown as NestExpressApplication);
  await app.init();

  const apiPrefix = app.get(ConfigService).get<string>('app.apiPrefix') ?? 'api/v1';
  return {
    app,
    http: request(app.getHttpServer()),
    prisma: app.get(PrismaService),
    prefix: `/${apiPrefix}`,
  };
}

export async function closeTestApp(ctx: TestApp): Promise<void> {
  await ctx.app.close();
}

/**
 * Signs in through the public endpoint and returns the access token. Tests get
 * credentials the same way real clients do — there is no test-only token
 * minting, so a broken guard cannot hide behind a helper.
 */
export async function loginToken(ctx: TestApp, email: string, password: string): Promise<string> {
  const response = await ctx.http.post(`${ctx.prefix}/auth/login`).send({ email, password }).expect(200);
  return (response.body as { data: { tokens: { accessToken: string } } }).data.tokens.accessToken;
}
