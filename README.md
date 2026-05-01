# Cortex Gateway

`cortex-gateway` is the production trust boundary for Cortex product surfaces.

It is responsible for:

- caller authentication
- tenant/org/user context
- request admission
- rate limits and quotas
- provider/BYOK ownership checks
- encrypted credential envelope seams
- audit event production
- fan-out target selection for internal Cortex services

It is intentionally separate from:

- `cortex-core`: routing and execution brain
- `cortex-mcp-server`: internal MCP execution adapter
- `cortex-bench`: evidence producer
- `cortex-storage-and-reporting`: evidence storage, aggregates, and reporting/query ownership

Core principle:

`MCP server is an execution adapter. Gateway is the trust boundary.`

## Stack

- Node.js
- NestJS
- TypeScript
- Redis for distributed hot-state seams
- SQLite now and Postgres-ready database seam for durable state
- Vault runtime reads for local and future hosted secret handling

## Install

```bash
npm install
```

## Run

For the local prod-shaped stack, use the compose flow in [docs/RUNBOOK.md](C:/Users/shakt/projects/Codex/Cortex-Codex/cortex/packages/cortex-gateway/docs/RUNBOOK.md).

For direct local dev of gateway alone:

```bash
npm run start:dev
```

Runtime config is environment-driven. The local defaults are intentionally usable, and env overrides are documented in [GATEWAY_V1_SPEC.md](C:/Users/shakt/projects/Codex/Cortex-Codex/cortex/packages/cortex-gateway/docs/GATEWAY_V1_SPEC.md).

## Endpoints

- `GET /health`
- `GET /ready`
- `POST /admit`
- `POST /v1/mcp/generate`

## Current operational story

The current v1 operational story is:

1. `cortex-gateway` authenticates and admits the caller.
2. `cortex-mcp-server` executes against `cortex-core` using Vault-backed provider resolution.
3. `cortex-bench` produces benchmark evidence plus normalized benchmark events.
4. `cortex-storage-and-reporting` consumes those events, persists them, and owns aggregates/query APIs.
5. future homepage/admin/reporting surfaces should read from storage/reporting, not scrape bench-local state.

Gateway does not own reporting storage or aggregation logic. It should eventually front those reporting-facing APIs cleanly, but the reporting service remains the data-plane owner.

## Vault runtime reads

Gateway resolves runtime secrets through a shared architecture-level Vault configuration with optional service-specific overrides.

Primary shared variables:

- `CORTEX_VAULT_ADDR`
- `CORTEX_VAULT_TOKEN`
- `CORTEX_VAULT_KV_MOUNT`
- `CORTEX_VAULT_ENV`
- `CORTEX_VAULT_PATH_PREFIX`

Gateway-specific overrides remain available when needed:

- `CORTEX_GATEWAY_VAULT_ADDR`
- `CORTEX_GATEWAY_VAULT_TOKEN`
- `CORTEX_GATEWAY_VAULT_KV_MOUNT`
- `CORTEX_GATEWAY_VAULT_ENV`
- `CORTEX_GATEWAY_VAULT_PATH_PREFIX`

See:

- [VAULT_LOCAL_SETUP.md](C:/Users/shakt/projects/Codex/Cortex-Codex/cortex/packages/cortex-gateway/docs/VAULT_LOCAL_SETUP.md)
- [GATEWAY_VAULT_CONTRACT.md](C:/Users/shakt/projects/Codex/Cortex-Codex/cortex/packages/cortex-gateway/docs/GATEWAY_VAULT_CONTRACT.md)

Provider API keys are not expected to be carried through gateway for the local prod-shaped path. Shared provider keys are resolved by `cortex-mcp-server` from Vault at execution time.

## Redis wiring

Gateway supports optional Redis-backed:

- distributed rate limiting
- auth token caching
- tenant usage and quota counters

## Postgres direction

Gateway now has a Postgres connectivity seam and config surface so we can move durable metadata off SQLite cleanly.

## MCP integration

Gateway exposes `POST /v1/mcp/generate` for production-shaped execution. It authenticates the public caller, applies admission/rate-limit/quota policy, then forwards to the internal MCP `/run` endpoint using the Vault-backed internal token path. Local env/config token values remain continuity fallbacks, not the preferred operating mode.

## Reporting relationship

Current v1 truth:

- gateway is not the reporting owner
- storage/reporting owns persistence and aggregate/query APIs
- bench-to-reporting event flow is now proven with a real fixture-backed integration path
- gateway polish should happen on top of that integrated base, not in isolation

Current freeze direction:

- gateway handles policy and trust
- MCP handles execution and provider secret resolution
- reporting handles durable evidence, aggregation, and reporting/query APIs
- provider keys should not live in compose env for the local prod-shaped stack
- shared internal gateway/MCP tokens should converge on the same Vault-backed model as provider secrets
