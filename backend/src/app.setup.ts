import { resolve } from 'node:path';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor.js';
import { RequestIdInterceptor } from './common/interceptors/request-id.interceptor.js';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor.js';
import { uploadStaticHeaders } from './modules/uploads/upload-static-headers.js';

/**
 * Every HTTP-level concern the server exposes: prefix, static uploads, security
 * middleware, global pipes/filters/interceptors, CORS and the docs UI.
 *
 * It lives apart from `main.ts` on purpose: `main.ts` is an entrypoint with a
 * side effect (it starts listening), so the e2e suite cannot import it. Sharing
 * this function means the tests exercise the SAME pipeline that serves
 * production traffic — a app booted without these pipes would prove nothing
 * about validation, guard order or the error envelope.
 */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService);
  const isProd = config.get<boolean>('app.isProd') ?? false;
  const apiPrefix = config.get<string>('app.apiPrefix') ?? 'api/v1';
  const corsOrigins = config.get<string[]>('app.corsOrigins') ?? [];
  const uploadDir = resolve(process.cwd(), config.get<string>('infra.uploadDir') ?? 'uploads');

  app.setGlobalPrefix(apiPrefix);
  app.use(cookieParser());

  // Locally stored uploads (UPLOAD_DRIVER=local) are served read-only here.
  // QA-0048: force attachment + nosniff so polyglot uploads cannot execute inline.
  app.useStaticAssets(uploadDir, {
    prefix: '/uploads/',
    setHeaders: (res, filePath) => {
      for (const [name, value] of Object.entries(uploadStaticHeaders(filePath))) {
        res.setHeader(name, value);
      }
    },
  });

  // Never compress SSE — compression buffers chunks and defeats heartbeats/fan-out.
  app.use(
    compression({
      filter: (req, res) => {
        const type = String(res.getHeader('Content-Type') ?? '');
        if (type.includes('text/event-stream')) return false;
        if (req.headers['x-no-compression']) return false;
        return compression.filter(req, res);
      },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: isProd
        ? {
            useDefaults: true,
            directives: {
              defaultSrc: ["'self'"],
              imgSrc: ["'self'", 'data:', 'https:'],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
            },
          }
        : false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Cart-Token',
      'X-Request-Id',
      'Idempotency-Key',
      // QA-0038 / SX-0001: browser cookie refresh/logout send these on cross-origin admin/storefront calls
      'X-Requested-With',
      'X-CSRF',
      'X-CSRF-Token',
    ],
    exposedHeaders: ['X-Request-Id'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(
    new RequestIdInterceptor(),
    new LoggingInterceptor(),
    new ResponseEnvelopeInterceptor(),
  );
  app.enableShutdownHooks();

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Elixir Labs Backend')
    .setDescription('Elixir Labs e-commerce API')
    .setVersion('1.0')
    .addBearerAuth()
    .addApiKey({ type: 'apiKey', name: 'X-Cart-Token', in: 'header' }, 'cart-token')
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  // Expose the interactive docs UI only outside production.
  if (!isProd) {
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  // Trust the first proxy hop so req.ip reflects the client behind Supabase/nginx.
  const server = app.getHttpAdapter().getInstance() as {
    set?: (key: string, value: number | boolean) => void;
  };
  server.set?.('trust proxy', 1);
}
