# syntax=docker/dockerfile:1
# Flamingo's production image (docs/deploy.md). Three stages:
#   build    installs the workspace and builds the app as Next standalone output
#   tools    the whole built workspace, for `prisma migrate deploy` and `seed:admin`
#   runtime  only `.next/standalone`: node apps/web/server.js
# Build: docker build -t flamingo-web .            (runtime, the default target)
#        docker build -t flamingo-tools --target tools .

FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile
# next.config.ts checks the server settings before building. These
# placeholders only pass that check: nothing secret is built in, and the real
# values are read when the server starts.
ENV NODE_ENV=production \
    DATABASE_URL=postgres://build:build@localhost:5432/build \
    BETTER_AUTH_SECRET=build-time-placeholder-not-a-real-secret-0000 \
    BETTER_AUTH_URL=http://localhost:3000 \
    REALTIME_DRIVER=memory
# The app's build also copies its static files into the standalone folder.
RUN pnpm turbo run build --filter=@waldo/web...

FROM build AS tools
ENV NODE_ENV=production
CMD ["pnpm", "--filter", "@waldo/db", "migrate:deploy"]

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
