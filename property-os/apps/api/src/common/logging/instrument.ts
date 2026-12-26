/**
 * Sentry initialisation (audit P1: "No observability ... Sentry").
 *
 * @sentry/nestjs requires Sentry.init() to run before any other module is
 * imported, so this file is imported as the very first line of main.ts. It is a
 * no-op unless SENTRY_DSN is set, which keeps local dev and CI clean while
 * giving production error tracking for free once the DSN is configured.
 */
import * as Sentry from '@sentry/nestjs';

const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV || 'development',
    release: process.env.SENTRY_RELEASE || undefined,
    // Keep performance tracing light by default; tune per environment.
    // Scheduled jobs and event listeners log their failures instead of throwing,
    // so logged errors have to reach Sentry too. Ordinary log lines stay out of it.
    integrations: [
      Sentry.pinoIntegration({ error: { levels: ['error', 'fatal'] }, log: { levels: [] } }),
    ],
    tracesSampleRate: parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE || '0.1'),
  });
}

export const sentryEnabled = Boolean(dsn);
