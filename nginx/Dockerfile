# syntax=docker/dockerfile:1
FROM node:24-alpine AS frontend-build
RUN corepack enable
WORKDIR /app

# 1. Package files only, so `pnpm install` is cached until dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY Management/package.json Management/package.json
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter @cems/management...

# 2. Source code.
COPY Management ./Management
COPY Services/shared/src/entities ./Services/shared/src/entities
RUN pnpm --dir Management build

FROM nginx:1.30-alpine
RUN apk upgrade --no-cache
COPY --from=frontend-build /app/Management/dist /usr/share/nginx/html
COPY nginx/templates /etc/nginx/templates
