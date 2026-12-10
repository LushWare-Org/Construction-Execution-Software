# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /app

# 1. Package files only: `pnpm install` below is reused from cache until a
#    package.json or the lockfile changes, so code-only rebuilds skip it.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY Services/package.json Services/package.json
COPY Services/shared/package.json Services/shared/package.json
COPY Services/auth-service/package.json Services/auth-service/package.json
COPY Services/projects-service/package.json Services/projects-service/package.json
# The pnpm store is kept between builds, so changed dependencies download only what is new.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store

# 2. Source code, then a copy of the service with production dependencies only
#    (no TypeScript, Prisma CLI or other build tools).
COPY Services ./Services
RUN pnpm --filter @cems/shared build && pnpm --filter @cems/projects-service build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @cems/projects-service deploy --prod --legacy --store-dir /pnpm/store /out

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
# Latest Alpine security fixes; remove package managers the running service never uses.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4001
CMD ["node", "dist/index.js"]
