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

## Non-Goals

- It does not route LLM calls itself.
- It does not reimplement `cortex-core` scoring or resilience.
- It does not own MCP protocol internals.
- It does not own benchmark reporting.
- It does not expose decrypted provider keys.

## Architecture

```text
External clients
        |
        v
cortex-gateway
        |
        +--> cortex-mcp-server
        +--> cortex-bench-runner
        +--> reporting/storage service
```

## Security Policy

- Images must be secret-free.
- Runtime secrets must be injected through env, mounted secret files, or a future secret manager adapter.
- Decrypted secrets must not be logged, returned, persisted in plaintext, or emitted in telemetry/audit events.
- Auth and tenant context must be established before fan-out.
- Rate limits and admission checks must run before fan-out.

## V1 Interfaces

- `AuthProvider`
- `TenantResolver`
- `RateLimiter`
- `AdmissionController`
- `SecretCipher`
- `CredentialVault`
- `AuditSink`
- `FanoutRouter`

Each interface should have a safe in-memory/local implementation for development and a clear path to managed production implementations.

## Stack

- Node.js
- NestJS
- TypeScript
- SQLite through repository abstractions

## Env Overrides

- `CORTEX_GATEWAY_AUTH_MODE`
- `CORTEX_GATEWAY_STATIC_TOKENS_JSON`
- `CORTEX_GATEWAY_REQUIRE_TENANT`
- `CORTEX_GATEWAY_RATE_LIMIT_ENABLED`
- `CORTEX_GATEWAY_REQUESTS_PER_MINUTE`
- `CORTEX_GATEWAY_RATE_LIMIT_BURST`
- `CORTEX_GATEWAY_MAX_BODY_BYTES`
- `CORTEX_GATEWAY_MAX_PROMPT_CHARS`
- `CORTEX_GATEWAY_SQLITE_PATH`
- `CORTEX_GATEWAY_MCP_URL`
- `CORTEX_GATEWAY_BENCH_URL`

## Current V1 Definition

Gateway V1 is ready when it can:

- authenticate a request
- resolve tenant context
- enforce rate/admission limits
- produce a sanitized audit event
- select an internal target
- preserve encrypted-secret boundaries
- run tests without external dependencies
