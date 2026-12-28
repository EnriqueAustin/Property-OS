# PropertyOS — Deployment & Operations

How to put PropertyOS on a server, keep it backed up and know when it breaks.
For a first client, follow section 8; the other sections explain the parts.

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
docker build -f apps/web/Dockerfile \
  --build-arg NEXT_PUBLIC_API_URL=https://api.example.co.za \
  --build-arg NEXT_PUBLIC_SITE_URL=https://app.example.co.za \
  -t propertyos-web .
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
- **Redis:** ElastiCache for Redis with AUTH and TLS
  (`REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_TLS=true`).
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
3. **Encryption at rest** and **TLS in transit** (`DB_SSL=true`, plus `DB_SSL_CA_FILE` if the
   provider uses its own certificate).

### Your own backups

The provider's backups do not include uploaded photos, and they go away with the
account. `deploy/backup.sh` saves the database and the photos together. It needs
only Docker, and can run while the app is in use:

```bash
cd property-os
./deploy/backup.sh .env.prod /var/backups/propertyos
```

Run it every night from cron, then copy the folder to another provider. Backups
hold guests' personal details, so keep them private. They are deleted after 30
days (`BACKUP_KEEP_DAYS`).

```cron
0 1 * * * cd /opt/propertyos/property-os && ./deploy/backup.sh .env.prod /var/backups/propertyos >> /var/log/propertyos-backup.log 2>&1
```

The scripts use Postgres 16 tools. For a newer server, set the matching image, for
example `PG_IMAGE=postgres:17-alpine`. Older tools refuse a newer server, and the
backup then stops with an error. Have cron email you when the command fails.

With S3 storage there is no photo volume: set `UPLOADS_VOLUME=` (empty) and turn
on versioning for the bucket.

### Restore test (before go-live, then every three months)

1. Make a new, empty database. The script refuses one that already has tables,
   so it cannot overwrite live data.
2. Copy `.env.prod` to `.env.restore` and change `DB_*` to the new database.
3. Restore:

   ```bash
   UPLOADS_VOLUME=restore-test-uploads ./deploy/restore.sh .env.restore /var/backups/propertyos/<backup>
   ```

It compares the row count and contents of every table with the backup, and fails
if any differ. Write down how long it took, then delete the test database.

To recover for real, do the same, then put the new `DB_*` values in `.env.prod`
and restart. The encryption keys must be the ones used when the backup was made.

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

## 8. First deployment on one server

`docker-compose.prod.yml` runs the API, the web app, Redis, and Caddy, which gets
the HTTPS certificates by itself. Postgres is separate (section 4).

1. Point two DNS names at the server, one for the app and one for the API. Use the
   same parent domain (`app.example.co.za` and `api.example.co.za`), because
   the sign-in cookies are not sent between unrelated domains.
2. Open ports 80 and 443 only.
3. Fill in the settings, tables and app:

   ```bash
   cd property-os
   cp deploy/env.prod.example .env.prod    # then fill in every value
   docker compose -f docker-compose.prod.yml --env-file .env.prod build
   docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm api npm run migration:run:prod
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
   curl -fsS https://api.example.co.za/health/ready
   ```

4. Set up the nightly backup and do a restore test (section 4).
5. Point an uptime monitor at `/health/ready` and at the web address (section 7).

To update later, repeat the build, migration and `up -d` commands. Take a backup first.

The dev `docker-compose.yml` has weak passwords and is for your own computer only.

---

## 9. When something is not set up

| Missing | What happens |
|---|---|
| Resend | The API will not start in production. If sending fails later, the owner gets an alert and the message shows as failed. |
| Sentry | Errors are only in the container logs. |
| A property's payment details | Guests are told the guest house will contact them. The room is held, and the owner gets an alert. |
| Google, WhatsApp, Channex, accounting keys | Those options are hidden or shown as not connected. |
| Platform PayFast account | Guest houses cannot pay for a subscription. |

---

## 10. Environment variable reference

Required in **production** (boot fails if missing — enforced by the Joi schema in
`apps/api/src/config/env.validation.ts`):

| Var | Purpose |
|-----|---------|
| `NODE_ENV` | Must be `production`. |
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Managed Postgres connection. |
| `JWT_SECRET` (≥32) | Access-token signing. |
| `JWT_REFRESH_SECRET` (≥32) | Refresh-token signing. |
| `FRONTEND_URL` | Base URL for email links / redirects (no localhost fallback in prod). |
| `CORS_ORIGINS` | Comma-separated allow-list. App refuses to boot if this is `*` or empty in production. |
| `ACCOUNTING_ENCRYPTION_KEY` (≥32) | Encrypts accounting OAuth tokens at rest. |
| `RESEND_API_KEY` | Transactional email (Resend). |
| `EMAIL_FROM` | From address for outbound email. |
| `REDIS_HOST` | Redis connection. |
| `API_URL` | Public address of the API. PayFast sends payment confirmations here. |

Optional (validated if present):

| Var | Default | Purpose |
|-----|---------|---------|
| `PORT` | `3001` | API listen port. |
| `DB_PORT` | `5432` | Postgres port. |
| `DB_POOL_MAX` | `20` | Connection pool size. |
| `DB_SSL`, `DB_SSL_CA_FILE` | `false` | TLS to Postgres, and the provider's own CA certificate if it has one. |
| `TRUST_PROXY` | — | Proxies in front of the API. The compose file sets `1`. Without it, all visitors share one rate limit. |
| `DB_MIGRATIONS_RUN` | `false` | Run migrations on boot. Keep `false`; use the release step. |
| `JWT_EXPIRY` | `15m` | Access-token TTL. |
| `GUEST_PII_ENCRYPTION_KEY` (≥32) | — | Encrypts guest PII at rest. |
| `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`, `REDIS_TLS` | — | For a managed Redis. |
| `SENTRY_DSN` | — | Enables Sentry when set. |
| `SENTRY_RELEASE`, `SENTRY_TRACES_SAMPLE_RATE` | `0.1` | Sentry tuning. |
| `LOG_LEVEL` | `info` (prod) | pino log level. |
| `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT` | — | Object storage for uploads. |
| `BILLING_PAYFAST_*` | — | The platform's PayFast account, for subscriptions. Guest payments use each property's own details from Settings. |
| `WHATSAPP_*` | — | WhatsApp provider. |
| `CHANNEX_API_KEY`, `CHANNEX_API_URL` | — | Channel-manager integration. |
| Accounting OAuth (`XERO_*`, `SAGE_*`, `QBO_*`, `ZOHO_*`, `FRESHBOOKS_*`) | — | Per-provider client credentials. |
| `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_UPLOADS_URL` | — | **Web build args**, built into the pages. The compose file sets them. |

Unlisted keys are allowed (schema uses `.unknown(true)`) so new integration vars
don't block boot.
