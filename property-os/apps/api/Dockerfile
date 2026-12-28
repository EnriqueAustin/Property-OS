# syntax=docker/dockerfile:1
#
# Multi-stage production image for the PropertyOS NestJS API (audit P1).
# Build context is the monorepo root (property-os/) so the npm workspaces and
# the package-lock resolve correctly:
#
#   docker build -f apps/api/Dockerfile -t propertyos-api .
#
# Runs as a non-root user and ships a health check that hits /health/live.

# ---- base -------------------------------------------------------------------
FROM node:24-alpine AS base
WORKDIR /app
# libc6-compat helps some prebuilt native binaries run on Alpine/musl.
RUN apk add --no-cache libc6-compat

# ---- deps (all deps, for building) -----------------------------------------
FROM base AS deps
# Toolchain for native modules (bcrypt).
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json turbo.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages ./packages
RUN --mount=type=cache,target=/root/.npm npm ci --fetch-retries=5 --workspace=api --include-workspace-root

# ---- build ------------------------------------------------------------------
FROM deps AS build
COPY . .
# turbo builds the api plus any workspace packages it depends on.
RUN npx turbo run build --filter=api

# ---- prod deps (runtime node_modules only) ---------------------------------
FROM base AS prod-deps
RUN apk add --no-cache python3 make g++
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY packages ./packages
RUN --mount=type=cache,target=/root/.npm npm ci --fetch-retries=5 --workspace=api --omit=dev && mkdir -p apps/api/node_modules

# ---- runner -----------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production
# Unprivileged user.
RUN addgroup -S nodejs && adduser -S nestjs -G nodejs

# Hoisted production node_modules + the compiled app.
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/package.json ./package.json

WORKDIR /app/apps/api
# A volume mounted here takes this owner the first time it is used.
RUN mkdir uploads && chown nestjs:nodejs uploads
USER nestjs

ENV PORT=3001
EXPOSE 3001

# Liveness probe for container orchestrators (busybox wget ships with the image).
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3001}/health/live" || exit 1

# Run DB migrations as a release step BEFORE starting (see docs/DEPLOYMENT.md):
#   docker run --rm propertyos-api npm run migration:run:prod
CMD ["node", "dist/main.js"]
