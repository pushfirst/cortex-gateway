# Cortex Gateway Runbook

## Local Prod-Shaped Flow

This is the frozen local integration pattern for the current Cortex stack:

- `cortex-gateway` is the public trust boundary.
- `cortex-mcp-server` is the internal execution adapter.
- shared provider API keys are resolved by MCP from Vault at execution time.
- gateway does not ferry plaintext provider API keys to MCP.
- Redis and Postgres run inside the local compose network.
- local Vault runs inside the compose network as the `vault` service.
- a one-shot `vault-seed` compose service writes internal tokens and provider keys before MCP and gateway start.
- `cortex-bench` emits evidence and benchmark lifecycle events.
- `cortex-storage-and-reporting` consumes those events and owns durable reporting state.

## Prerequisites

- local compose-managed Vault container is running
- shared Vault wiring is configured through `CORTEX_VAULT_*` or service-specific `CORTEX_GATEWAY_VAULT_*` / `CORTEX_MCP_VAULT_*`
- internal and provider secret records exist under `<kv-mount>/<path-prefix>/<env>/...`
- the gateway static token record exists under `<kv-mount>/<path-prefix>/<env>/internal/gateway`
- the shared MCP internal token exists under `<kv-mount>/<path-prefix>/<env>/internal/mcp`
- provider records under `<kv-mount>/<path-prefix>/<env>/providers/<provider>` contain `api_key`
- `.env` contains wiring only; provider keys should be seeded into Vault rather than left in service runtime env

## Rebuild And Start

From `C:\Users\shakt\projects\Codex\Cortex-Codex\cortex\packages\cortex-gateway`:

```powershell
docker compose --env-file ..\..\.env down
docker compose --env-file ..\..\.env up --build
```

The compose stack now includes:

- `vault`
- `vault-seed`
- `redis`
- `postgres`
- `mcp`
- `gateway`
- `web`

`vault-seed` reads provider keys from `C:\Users\shakt\projects\Codex\Cortex-Codex\cortex\.env` and writes them into Vault before `mcp` and `gateway` start.

Completed benchmark artifacts are mirrored into `C:\Users\shakt\projects\Codex\Cortex-Codex\cortex\benchmark-results\<run-or-campaign-id>` via the shared compose mount so you can inspect the exact JSON, SQLite, campaign YAML, and bundle outputs from the last run without pulling them manually.

## Health Checks

```bash
curl http://127.0.0.1:8080/health
curl http://127.0.0.1:8080/ready
curl http://127.0.0.1:8000/health
curl http://127.0.0.1:8000/ready
```

Expected shape:

- gateway `/ready` is healthy
- MCP `/ready` is healthy
- MCP health reports Vault-backed provider-secret resolution enabled and ready

## End-To-End Smoke

```bash
curl -X POST http://127.0.0.1:8080/v1/mcp/generate \
  -H "Authorization: Bearer replace-me" \
  -H "Content-Type: application/json" \
  -d "{\"prompt\":\"Say hello in one line\",\"provider\":\"google\"}"
```

Expected result:

- `ok: true`
- gateway audit metadata present
- routed Cortex response present
- provider execution succeeds without provider keys in compose env

## Reporting Integration Note

Gateway does not currently own reporting APIs, but the broader v1 operational story now includes the reporting path:

1. run benchmark execution through `cortex-bench`
2. emit benchmark lifecycle events to the shared benchmark topic contract
3. consume those events in `cortex-storage-and-reporting`
4. read aggregate/reporting state from storage/reporting rather than bench-local SQLite

The verified proof for that path currently lives in the reporting package integration test suite rather than this compose stack.

## Local Wiring Notes

Redis:

- `CORTEX_GATEWAY_REDIS_ENABLED=true`
- `CORTEX_GATEWAY_REDIS_URL=redis://redis:6379`

Postgres:

- `CORTEX_GATEWAY_DATABASE_BACKEND=postgres`
- `CORTEX_GATEWAY_POSTGRES_URL=postgresql://cortex:cortex-dev-password@postgres:5432/cortex_gateway`

Vault:

- `VAULT_ADDR=http://vault:8200` inside compose
- `CORTEX_VAULT_ADDR` or `CORTEX_GATEWAY_VAULT_ADDR`
- `CORTEX_VAULT_TOKEN` or `CORTEX_GATEWAY_VAULT_TOKEN`
- `CORTEX_VAULT_KV_MOUNT` or `CORTEX_GATEWAY_VAULT_KV_MOUNT`
- `CORTEX_VAULT_ENV` or `CORTEX_GATEWAY_VAULT_ENV`
- `CORTEX_VAULT_PATH_PREFIX` or `CORTEX_GATEWAY_VAULT_PATH_PREFIX`

## Internal Token Policy

Frozen decision:

- shared internal gateway/MCP tokens follow a Vault-first policy
- provider secrets already follow the preferred MCP-side Vault resolution path
- local env/config token values exist only as continuity fallbacks for local recovery or transitional troubleshooting
- the preferred operating story is that both provider keys and shared internal tokens are sourced from Vault

## Troubleshooting

If gateway returns `target_failed`:

1. check `docker compose logs gateway`
2. check `docker compose logs mcp`
3. check `docker compose logs vault-seed`
4. confirm shared Vault wiring and secret paths are configured correctly
5. confirm gateway static token and MCP internal token values match expected records
6. confirm MCP `/ready` is healthy
7. if the broader demo depends on reporting, verify the reporting test lane or reporting service health separately
