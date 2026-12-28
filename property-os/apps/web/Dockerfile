# syntax=docker/dockerfile:1
#
# Multi-stage production image for the PropertyOS Next.js web app (audit P1).
# Uses Next's standalone output (next.config.js: output: 'standalone').
# Build context is the monorepo root (property-os/):
#
#   docker build -f apps/web/Dockerfile \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.example.com -t propertyos-web .
#
# Runs as a non-root user with a health check on the home route.

# ---- base -------------------------------------------------------------------
FROM node:24-alpine AS base
WORKDIR /app
RUN apk add --no-cache libc6-compat

# ---- deps -------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json turbo.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY packages ./packages
RUN --mount=type=cache,target=/root/.npm npm ci --fetch-retries=5 --workspace=web --include-workspace-root

# ---- build ------------------------------------------------------------------
FROM deps AS build
COPY . .
# Public, build-time API URL is baked into the client bundle; pass at build.
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_UPLOADS_URL
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV NEXT_PUBLIC_UPLOADS_URL=${NEXT_PUBLIC_UPLOADS_URL}
RUN test -n "$NEXT_PUBLIC_API_URL" || (echo "Set the NEXT_PUBLIC_API_URL build argument" && exit 1)
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx turbo run build --filter=web

# ---- runner -----------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
RUN addgroup -S nodejs && adduser -S nextjs -G nodejs

# Standalone server bundle (outputFileTracingRoot => monorepo-root layout, so
# the server lives at apps/web/server.js and node_modules are bundled in).
COPY --from=build --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public

USER nextjs

ENV PORT=3000
ENV HOSTNAME=0.0.0.0
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/" || exit 1

CMD ["node", "apps/web/server.js"]
