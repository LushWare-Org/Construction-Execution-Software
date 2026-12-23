# syntax=docker/dockerfile:1
# One container per environment: one Node process runs every service in services.json and the gateway (portal + /api).
# Build from the repository root: docker build -f deploy/Dockerfile -t cems .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts
RUN pnpm --dir Services build && pnpm --dir Management build
RUN find . -name package.json -not -path "*/node_modules/*" | tar -cf /manifests.tar -T - \
 && tar -cf /app.tar services.json scripts/dev-gateway.mjs deploy/start.mjs Management/dist Services/*/dist

FROM node:24-alpine AS deps
RUN corepack enable
WORKDIR /app
COPY --from=build /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=build /manifests.tar /tmp/manifests.tar
RUN tar -xf /tmp/manifests.tar \
 && pnpm install --frozen-lockfile --prod --ignore-scripts --filter "./Services/**" \
 && rm -rf /tmp/manifests.tar node_modules/.pnpm/prisma@* node_modules/.pnpm/@prisma+studio-core@* \
           node_modules/.pnpm/effect@* node_modules/.pnpm/@electric-sql+pglite@* node_modules/.pnpm/typescript@*
COPY --from=build /app.tar /tmp/app.tar
RUN tar -xf /tmp/app.tar && rm /tmp/app.tar

FROM node:24-alpine
ENV NODE_ENV=production STATIC_DIR=/app/Management/dist NODE_OPTIONS=--max-old-space-size=384
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
COPY --from=deps --chown=node:node /app ./
USER node
EXPOSE 8080
CMD ["node", "deploy/start.mjs"]
