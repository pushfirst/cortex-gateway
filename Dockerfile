FROM node:22-slim AS deps

WORKDIR /app
COPY cortex-gateway/package.json cortex-gateway/package-lock.json* ./
RUN npm install

FROM node:22-slim AS build

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY cortex-gateway/package.json cortex-gateway/tsconfig.json cortex-gateway/tsconfig.build.json cortex-gateway/nest-cli.json ./
COPY cortex-gateway/src ./src
RUN npm run build

FROM node:22-slim AS node-runtime

WORKDIR /app
COPY cortex-gateway/package.json cortex-gateway/package-lock.json* ./
RUN npm install --omit=dev

FROM python:3.12-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

COPY --from=node-runtime /usr/local/bin/node /usr/local/bin/node
COPY --from=node-runtime /usr/local/lib/node_modules /usr/local/lib/node_modules
COPY --from=node-runtime /app/package.json /app/package-lock.json* ./
COPY --from=node-runtime /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY cortex-gateway/config ./config
COPY cortex-gateway/docs ./docs
COPY cortex-gateway/scripts ./scripts
COPY cortex-core ./python/cortex-core
COPY cortex-bench ./python/cortex-bench
RUN python -m pip install --no-cache-dir ./python/cortex-core ./python/cortex-bench

ENV CORTEX_GATEWAY_BENCH_PYTHON_EXECUTABLE=python
ENV CORTEX_GATEWAY_BENCH_RUNNER_SCRIPT_PATH=/app/scripts/website_bench_runner.py

EXPOSE 8080

CMD ["node", "dist/main.js"]
