// Sentry must be initialised before anything else is imported (audit P1).
// This is a no-op unless SENTRY_DSN is set.
import './common/logging/instrument';

import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { trustProxySetting } from './config/trust-proxy';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

// Process-level safety net (UAT C1: one unhandled rejection in a PDF export
// killed the whole API for every tenant). Registered before bootstrap so boot
// failures are covered; switches to the pino logger once DI is ready.
let appLogger: Pick<Logger, 'error'> | undefined;
const logFatal = (msg: string, err: unknown) => {
  const e = err instanceof Error ? err : new Error(String(err));
  if (appLogger) appLogger.error({ err: e }, msg);
  else console.error(msg, e);
};

// unhandledRejection: log and KEEP RUNNING. A rejected promise is almost always
// scoped to a single request/job, and the process state is still consistent.
process.on('unhandledRejection', (reason) => {
  logFatal('Unhandled promise rejection', reason);
});

// uncaughtException: log and EXIT. After a synchronous throw escapes the event
// loop the process state is undefined (half-applied work, leaked handles), so
// continuing is not safe. Exit non-zero so the supervisor (Docker/PM2) restarts
// a clean process; the short timer lets the log line flush.
process.on('uncaughtException', (err) => {
  logFatal('Uncaught exception, shutting down', err);
  setTimeout(() => process.exit(1), 500).unref();
});

async function bootstrap() {
  // bufferLogs so early boot logs are flushed through the pino logger once DI
  // is ready, giving us structured JSON logs from the first line.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true, rawBody: true });
  const logger = app.get(Logger);
  app.useLogger(logger);
  appLogger = logger;

  app.set('trust proxy', trustProxySetting());
  app.enableShutdownHooks();
  app.use(helmet());
  app.use(cookieParser());
  // Mount the API under /api, but keep the health probes at the root so load
  // balancers / uptime monitors can poll conventional /health paths.
  app.setGlobalPrefix('api', {
    exclude: ['health', 'health/live', 'health/ready'],
  });

  const isProduction = process.env.NODE_ENV === 'production';
  const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  // Refuse to boot in production with an insecure/empty CORS config (audit P1).
  if (isProduction) {
    if (allowedOrigins.length === 0) {
      throw new Error(
        'CORS_ORIGINS must be set to an explicit origin allow-list in production.',
      );
    }
    if (allowedOrigins.includes('*')) {
      throw new Error(
        "CORS_ORIGINS='*' is not allowed in production (credentials are enabled). " +
          'Set an explicit comma-separated origin allow-list.',
      );
    }
  }

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());

  await app.listen(process.env.PORT ?? 3001);
}
// B25: a failed boot (bad env, DB unreachable, port in use) must exit non-zero
// so the orchestrator restarts/flags it instead of leaving a dead process.
bootstrap().catch((err) => {
  if (appLogger) appLogger.error({ err }, 'API failed to start');
  // eslint-disable-next-line no-console
  else console.error('[bootstrap] API failed to start:', err?.stack ?? err);
  process.exit(1);
});
