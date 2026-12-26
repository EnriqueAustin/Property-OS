import { Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'crypto';
import { safeUrl } from './safe-url';
import type { IncomingMessage, ServerResponse } from 'http';

/**
 * Structured JSON logging (audit P1: "No observability ... structured logging,
 * request IDs"). nestjs-pino wraps pino-http so every request is logged as JSON
 * with a correlation id. In development we pipe through pino-pretty for
 * human-readable output; in production we emit raw JSON for log aggregators.
 *
 * Secrets are redacted (authorization / cookie headers, password / token
 * fields) so we never leak credentials into logs.
 */
const isProduction = process.env.NODE_ENV === 'production';

export const AppLoggerModule = LoggerModule.forRoot({
  pinoHttp: {
    level: process.env.LOG_LEVEL || (isProduction ? 'info' : 'debug'),
    // Correlation id: honour an inbound x-request-id, otherwise generate one,
    // and echo it back on the response so clients/proxies can trace a request.
    genReqId: (req: IncomingMessage, res: ServerResponse) => {
      const existing =
        (req.headers['x-request-id'] as string) ||
        (req.headers['x-correlation-id'] as string);
      const id = existing || randomUUID();
      res.setHeader('x-request-id', id);
      return id;
    },
    customProps: (req: any) => ({ requestId: req.id }),
    autoLogging: {
      // Don't spam the logs with health-check polling from load balancers.
      ignore: (req: IncomingMessage) =>
        req.url === '/health' ||
        req.url === '/health/live' ||
        req.url === '/health/ready',
    },
    serializers: {
      req: (req: { url?: string; query?: unknown; params?: unknown }) => {
        const { query: _query, params: _params, ...rest } = req;
        return { ...rest, url: safeUrl(req.url) };
      },
    },
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        'req.body.password',
        'req.body.currentPassword',
        'req.body.newPassword',
        'req.body.token',
        'req.body.refreshToken',
        'req.body.accessToken',
        'req.body.secret',
        '*.password',
        '*.token',
      ],
      censor: '[REDACTED]',
    },
    transport: isProduction
      ? undefined
      : {
          target: 'pino-pretty',
          options: {
            singleLine: true,
            colorize: true,
            translateTime: 'SYS:HH:MM:ss',
            ignore: 'pid,hostname',
          },
        },
  },
});

/**
 * Convenience module so AppModule can simply `imports: [LoggingModule]`.
 */
@Module({
  imports: [AppLoggerModule],
  exports: [AppLoggerModule],
})
export class LoggingModule {}
