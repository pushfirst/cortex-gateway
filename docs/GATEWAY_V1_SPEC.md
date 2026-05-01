# Cortex Gateway V1 Spec

## Purpose

`cortex-gateway` is the production trust boundary in front of Cortex internal services.

It should centralize:

- authentication
- tenant/org/user context
- request admission
- rate limits and quotas
- credential ownership checks
- encrypted secret-envelope seams
- audit event production
- fan-out to internal Cortex modules

## Stack

- Node.js
- NestJS
- TypeScript
- Redis for distributed hot-state seams
- SQLite by default
- Postgres-ready database seam for durable state

## Env Overrides

- `CORTEX_GATEWAY_AUTH_MODE`
- `CORTEX_GATEWAY_STATIC_TOKENS_JSON`
- `CORTEX_GATEWAY_REQUIRE_TENANT`
- `CORTEX_GATEWAY_RATE_LIMIT_ENABLED`
- `CORTEX_GATEWAY_REQUESTS_PER_MINUTE`
- `CORTEX_GATEWAY_RATE_LIMIT_BURST`
- `CORTEX_GATEWAY_REDIS_ENABLED`
- `CORTEX_GATEWAY_REDIS_URL`
- `CORTEX_GATEWAY_REDIS_KEY_PREFIX`
- `CORTEX_GATEWAY_AUTH_CACHE_TTL_SECONDS`
- `CORTEX_GATEWAY_REDIS_CONNECT_TIMEOUT_MS`
- `CORTEX_GATEWAY_QUOTA_ENABLED`
- `CORTEX_GATEWAY_DAILY_REQUEST_LIMIT`
- `CORTEX_GATEWAY_DAILY_TOKEN_LIMIT`
- `CORTEX_GATEWAY_DAILY_COST_USD_LIMIT`
- `CORTEX_GATEWAY_DATABASE_BACKEND`
- `CORTEX_GATEWAY_SQLITE_PATH`
- `CORTEX_GATEWAY_POSTGRES_URL`
- `CORTEX_GATEWAY_POSTGRES_SCHEMA`
- `CORTEX_GATEWAY_MCP_URL`
- `CORTEX_GATEWAY_MCP_RUN_URL`
- `CORTEX_GATEWAY_MCP_INTERNAL_TOKEN`
- `CORTEX_GATEWAY_MCP_REQUEST_TIMEOUT_MS`

## MCP Integration

- Public callers do not talk directly to the internal MCP execution adapter in hosted mode.
- Gateway authenticates the caller, resolves tenant context, applies admission/rate limits, and calls MCP `/run`.
- Redis may back distributed rate limiting, auth/session cache state, and tenant quota counters.
- Gateway forwards only request context needed by MCP: subject, tenant, user, organization, audit ID, and trace metadata.
- Long-lived MCP HTTP-stream sessions are transport state only. Idle sessions may be closed by proxy/server timeout because tenant/user context is propagated per request.
