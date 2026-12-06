import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { assertPaymentEnv } from './config/payment-env.js';
import { assertProductionGuards } from './config/production-guards.js';
import { initSentry } from './observability/sentry.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  await initSentry(process.env.npm_package_version);
  // Fail before the first request instead of at the first customer payment.
  // Runs outside Nest because `abortOnError: false` below only logs boot errors.
  assertProductionGuards();
  assertPaymentEnv();
  // rawBody is retained as a diagnostic affordance (a provider that signed the exact
  // payload bytes could be reconciled against it), but it authenticates nothing here:
  // the Paymob callback is verified over the concatenated VALUES of its transaction
  // fields, read from the parsed body. No code path consumes req.rawBody today.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    abortOnError: false,
  });

  configureApp(app);

  const config = app.get(ConfigService);
  const port = config.get<number>('app.port') ?? 3000;
  const apiPrefix = config.get<string>('app.apiPrefix') ?? 'api/v1';
  await app.listen(port);
  logger.log(`Application running on port ${port} (prefix: /${apiPrefix}, docs: /api/docs)`);
}

void bootstrap();
