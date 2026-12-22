# Build from the repo root: docker build -f apps/api/Dockerfile -t mealhrs-api .
FROM node:22-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/domain/package.json packages/domain/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm install --frozen-lockfile --filter @mealhrs/api...
COPY tsconfig.base.json ./
COPY packages/domain packages/domain
COPY packages/contracts packages/contracts
COPY apps/api apps/api

FROM node:22-slim
ENV NODE_ENV=production PORT=4000 HOST=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
WORKDIR /app/apps/api
EXPOSE 4000
# shortcut: runs TypeScript through tsx (a devDependency) because the api has no emit build; add a tsc/esbuild emit step and run plain node when apps/api/package.json gets one.
CMD ["node_modules/.bin/tsx", "src/main.ts"]
