# Build from the repo root: docker build -f apps/web/Dockerfile -t mealhrs-web .
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/domain/package.json packages/domain/
COPY packages/contracts/package.json packages/contracts/
COPY packages/mocks/package.json packages/mocks/
COPY packages/ui/package.json packages/ui/
RUN pnpm install --frozen-lockfile --filter @mealhrs/web...
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
# Inlined at build time; production refuses mock mode.
ARG NEXT_PUBLIC_USE_HTTP_API=true
ENV NEXT_PUBLIC_USE_HTTP_API=$NEXT_PUBLIC_USE_HTTP_API NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @mealhrs/web build

FROM node:22-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
WORKDIR /app/apps/web
EXPOSE 3000
# API_URL must be set at runtime (server-side only).
CMD ["node_modules/.bin/next", "start"]
