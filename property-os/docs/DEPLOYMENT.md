# PropertyOS — Deployment & Operations

Operational runbook for shipping PropertyOS to staging and production, covering
hosting, managed Postgres with point-in-time recovery (PITR), the migration
release step, secrets, backups, uptime monitoring and the full environment
variable reference. Addresses the "P1 — Production & operations" items in
[`SAAS-READINESS-AUDIT.md`](../SAAS-READINESS-AUDIT.md).

---

## 1. Architecture at a glance

| Component | What | Image / build |
|-----------|------|---------------|
| `api` | NestJS API (apps/api) | `apps/api/Dockerfile` (multi-stage, non-root, `/health*` probes) |
| `web` | Next.js 16 app (apps/web), standalone output | `apps/web/Dockerfile` |
| `redis` | Cache, throttling, queues | `redis:7-alpine` (managed Redis in prod recommended) |
| Postgres | Primary datastore | **Managed** (not in compose) — PITR + automated backups |

Both Dockerfiles build from the **monorepo root** (`property-os/`) so npm
workspaces resolve. Build locally with:

```bash
cd property-os
docker build -f apps/api/Dockerfile -t propertyos-api .
docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://api.example.com -t propertyos-web .
```

---

## 2. Environments: staging vs production

Run **two isolated stacks** — never share a database, Redis or secrets between
them.

| | Staging | Production |
|---|---------|------------|
| Purpose | Pre-release verification, migration dry-runs, restore tests | Live customer traffic |
| Data | Anonymised / synthetic | Real customer + guest PII (POPIA applies) |
| `NODE_ENV` | `production` | `production` |
| Postgres | Small managed instance, PITR on | Managed, PITR on, read replica optional |
| Secrets | Separate secret store / env file | Separate secret store / env file |
| `DB_MIGRATIONS_RUN` | `false` (run as release step) | `false` (run as release step) |

Staging should mirror production config as closely as possible so migrations and
container builds that pass there are trustworthy.

---

## 3. Hosting options

### Option A — AWS `af-south-1` (Cape Town) — recommended for data residency
South African guest PII under POPIA is easiest to defend when it stays in
region. Suggested shape:

- **API/Web:** ECS Fargate (or App Runner) running the two images, behind an ALB.
- **Postgres:** RDS for PostgreSQL in `af-south-1`, Multi-AZ, automated backups
  + PITR enabled.
- **Redis:** ElastiCache for Redis (enable AUTH + in-transit TLS — see §9 Redis
  auth follow-up).
- **Object storage:** S3 bucket in `af-south-1` for uploads (`S3_*` vars).
- **Secrets:** AWS Secrets Manager / SSM Parameter Store, injected as env vars.

### Option B — Fly.io / Render — recommended for simplicity / speed
- Deploy both Dockerfiles directly. Fly has a Johannesburg (`jnb`) region for
  partial data residency.
- **Postgres:** Fly Postgres (enable scheduled snapshots) or a managed provider
  such as Neon/Supabase/Crunchy with PITR. Render offers managed Postgres with
  PITR on paid tiers.
- **Redis:** Upstash / Fly Redis / Render Key Value.
- **Secrets:** `fly secrets set ...` / Render environment groups.

Pick **one** per environment and keep staging and prod on the same provider to
avoid config drift.

---

## 4. Managed Postgres, backups & PITR

**Do not self-host Postgres for production.** Use a managed service with:

1. **Automated daily backups** with a retention window (≥ 7 days, 30+ preferred).
2. **Point-in-time recovery (PITR)** — continuous WAL archiving so you can
   restore to any second within the retention window (covers "oops, bad
   migration / bad delete at 14:32").
3. **Encryption at rest** and **TLS in transit** (`DB_SSL`/sslmode where the
   driver supports it).

### Restore test (do this before go-live, then quarterly)

A backup you have never restored is not a backup. Run a real restore drill:

```bash
# 1. In the managed console / CLI, restore the latest backup (or a PITR target)
#    into a NEW throwaway instance — never over the live DB.
# 2. Point a staging API at it and run the health check + a few read queries:
curl -fsS https://staging-api.example.com/health/ready
# 3. Spot-check row counts for bookings / payments / guests vs production.
# 4. Record the RTO (time to restore) and tear the instance down.
```

Document the measured **RTO** (restore time) and **RPO** (max data loss window —
with PITR this is seconds) in your incident runbook.

---

## 5. Migrations as a release step

Migrations **must not run on every app boot** — with more than one API instance
they race. `migrationsRun` is now env-driven (`DB_MIGRATIONS_RUN`, default
`false`). Run migrations as an explicit release step against the compiled image:

```bash
# One-off release task, run once per deploy BEFORE rolling out new app instances:
docker run --rm --env-file .env.prod propertyos-api npm run migration:run:prod
# (compose equivalent)
docker compose -f docker-compose.prod.yml --env-file .env.prod \
  run --rm api npm run migration:run:prod
```

- `migration:run:prod` uses the compiled `dist/data-source.js` and the `typeorm`
  CLI (a production dependency) — no ts-node needed in the image.
- `migration:run` (ts-node, `src/data-source.ts`) is the dev equivalent.
- On ECS/Fly/Render, model this as a pre-deploy "release command" / one-off task.
- Entities are auto-loaded (`autoLoadEntities: true`) and migrations are loaded
  by glob, so new migration files register automatically — no hand-maintained
  list to forget (this previously caused `AddRoomPhotos` / `AddBookingMode` to be
  skipped on fresh prod DBs).

**Order of a deploy:** build images → run migration release step → roll out new
`api`/`web` → verify `/health/ready`.

---

## 6. Secrets management

- **Never commit secrets.** `.env*` is git-ignored; only `.env.example` is
  tracked. `.dockerignore` keeps `.env*` out of images.
- Source secrets from the platform's secret store (AWS Secrets Manager/SSM, Fly
  secrets, Render env groups) and inject as environment variables.
- Rotate `JWT_SECRET`, `JWT_REFRESH_SECRET`, `ACCOUNTING_ENCRYPTION_KEY` and
  `GUEST_PII_ENCRYPTION_KEY` on a schedule. **Rotating the encryption keys
  requires re-encrypting stored data** — plan a migration before rotating them.
- The app validates required vars at boot (Joi schema): a missing secret in
  production makes the container fail fast instead of starting broken.

---

## 7. Observability

- **Structured logs:** JSON via `nestjs-pino`, one line per request with a
  `requestId`. An inbound `x-request-id` header is honoured and echoed on the
  response; otherwise one is generated. `authorization`/`cookie` headers and
  `password`/`token` fields are redacted. Ship stdout to your platform's log
  aggregator (CloudWatch, Fly/Render logs, Datadog, etc.).
- **Error tracking:** Sentry via `@sentry/nestjs`, initialised only when
  `SENTRY_DSN` is set (`common/logging/instrument.ts`). Set `SENTRY_DSN` +
  `SENTRY_RELEASE` per environment.
- **Health probes** (unauthenticated, not throttled, mounted at the root):
  - `GET /health/live` — liveness (process up; no external deps). Use for the
    container/orchestrator liveness probe.
  - `GET /health/ready` — readiness (DB + Redis reachable). Use for load-balancer
    readiness and for gating traffic after deploy.
  - `GET /health` — same as ready.

### Uptime monitoring

Point an external monitor (UptimeRobot, Better Stack, Pingdom, or a CloudWatch
Synthetics canary) at `https://<api-host>/health/ready` and the web root, at
1-minute intervals, with alerting to email/Slack/PagerDuty. Alert on: probe
failure, elevated 5xx, and Sentry error-rate spikes.

---

## 8. Production compose (single-host / small deploys)

`docker-compose.prod.yml` runs `api`, `web` and `redis` (Postgres is external).
No pgAdmin, no default passwords; all config comes from an env file:

```bash
cd property-os
cp apps/api/.env.example .env.prod   # fill in REAL secrets, point DB_* at managed PG
docker compose -f docker-compose.prod.yml --env-file .env.prod \
  run --rm api npm run migration:run:prod          # release step
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```

The dev `docker-compose.yml` (pgAdmin, weak passwords) is **local-only** and must
never be used in production.

---

## 9. Known follow-ups / caveats

- **Redis AUTH:** the cache client (`apps/api/src/common/cache/cache.module.ts`)
  connects with host/port only. The prod compose keeps Redis on the internal
  network with no published port. To use a managed Redis with AUTH/TLS, add
  `REDIS_PASSWORD` / `REDIS_URL` support to that client.
- **DB SSL:** add `ssl`/`sslmode=require` to the TypeORM config when the managed
  provider requires TLS (most do).

---

## 10. Environment variable reference

Required in **production** (boot fails if missing — enforced by the Joi schema in
`apps/api/src/config/env.validation.ts`):

| Var | Purpose |
|-----|---------|
| `NODE_ENV` | Must be `production`. |
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Managed Postgres connection. |
| `JWT_SECRET` (≥16) | Access-token signing. |
| `JWT_REFRESH_SECRET` (≥16) | Refresh-token signing. |
| `FRONTEND_URL` | Base URL for email links / redirects (no localhost fallback in prod). |
| `CORS_ORIGINS` | Comma-separated allow-list. App refuses to boot if this is `*` or empty in production. |
| `ACCOUNTING_ENCRYPTION_KEY` (≥32) | Encrypts accounting OAuth tokens at rest. |
| `RESEND_API_KEY` | Transactional email (Resend). |
| `EMAIL_FROM` | From address for outbound email. |
| `REDIS_HOST` **or** `REDIS_URL` | Redis connection (at least one required). |

Optional (validated if present):

| Var | Default | Purpose |
|-----|---------|---------|
| `PORT` | `3001` | API listen port. |
| `DB_PORT` | `5432` | Postgres port. |
| `DB_POOL_MAX` | `20` | Connection pool size. |
| `DB_SYNCHRONIZE` | `false` | Never `true` in prod. |
| `DB_MIGRATIONS_RUN` | `false` | Run migrations on boot. Keep `false`; use the release step. |
| `JWT_EXPIRY` | `15m` | Access-token TTL. |
| `JWT_REFRESH_EXPIRY` | `7d` | Refresh-token TTL. |
| `API_URL`, `APP_URL` | — | Absolute URLs where referenced. |
| `GUEST_PII_ENCRYPTION_KEY` (≥32) | — | Encrypts guest PII at rest. |
| `REDIS_PORT` | — | With `REDIS_HOST`. |
| `SENTRY_DSN` | — | Enables Sentry when set. |
| `SENTRY_RELEASE`, `SENTRY_TRACES_SAMPLE_RATE` | `0.1` | Sentry tuning. |
| `LOG_LEVEL` | `info` (prod) | pino log level. |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT` | — | Object storage for uploads. |
| `PAYFAST_*` | — | PayFast payment gateway. |
| `WHATSAPP_*` | — | WhatsApp provider. |
| `CHANNEX_API_KEY`, `CHANNEX_API_URL` | — | Channel-manager integration. |
| Accounting OAuth (`XERO_*`, `SAGE_*`, `QBO_*`, `ZOHO_*`, `FRESHBOOKS_*`) | — | Per-provider client credentials. |
| `NEXT_PUBLIC_API_URL` | — | **Web build arg** — baked into the client bundle at build time. |

Unlisted keys are allowed (schema uses `.unknown(true)`) so new integration vars
don't block boot.
