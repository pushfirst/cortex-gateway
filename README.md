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
- reporting/storage services

Core principle:

`MCP server is an execution adapter. Gateway is the trust boundary.`

## Stack

- Node.js
- NestJS
- TypeScript
- SQLite through repository abstractions

## Install

```bash
npm install
```

## Run

```bash
npm run start:dev
```

Runtime config is environment-driven. The local defaults are intentionally usable, and env overrides are documented in `docs/GATEWAY_V1_SPEC.md`.

## Current Scope

This first slice is a production-shaped control-plane foundation, not a public SaaS application. It provides clean contracts and a minimal HTTP health/admission surface so MCP, benchmark, and future services can integrate behind one security model.

## Endpoints

- `GET /health`
- `GET /ready`
- `POST /admit`
