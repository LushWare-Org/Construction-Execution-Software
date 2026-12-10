# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY Services/package.json Services/package.json
COPY Services/shared/package.json Services/shared/package.json
COPY Services/auth-service/package.json Services/auth-service/package.json
COPY Services/projects-service/package.json Services/projects-service/package.json
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store

COPY Services ./Services
RUN pnpm --filter @cems/shared build && pnpm --filter @cems/auth-service build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @cems/auth-service deploy --prod --legacy --store-dir /pnpm/store /out

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
CMD ["node", "dist/index.js"]
