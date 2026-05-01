# Cortex Gateway Vault Local Setup

This document defines the minimum local Vault workflow for Cortex development.

## Purpose

Use Vault locally for:

- provider API keys
- internal gateway/MCP shared secrets
- future tenant BYOK secrets
- future transit-backed envelope encryption

Do not use Vault as an identity provider. Vault is the local secret manager here.

## Image

Use the verified HashiCorp image:

- `docker.io/hashicorp/vault:1.21`

References:

- Vault dev mode: https://developer.hashicorp.com/vault/docs/concepts/dev-server
- KV secrets engine: https://developer.hashicorp.com/vault/docs/secrets/kv
- Transit secrets engine: https://developer.hashicorp.com/vault/docs/secrets/transit
- Docker image: https://hub.docker.com/r/hashicorp/vault/

## Local Dev Run

Run Vault in dev mode only for local development:

```powershell
docker run --cap-add=IPC_LOCK `
  --name cortex-vault `
  -p 8200:8200 `
  -e VAULT_DEV_ROOT_TOKEN_ID=<dev-root-token> `
  -e VAULT_DEV_LISTEN_ADDRESS=0.0.0.0:8200 `
  -d docker.io/hashicorp/vault:1.21
```

Export local session variables before using the helper utility or talking to Vault directly:

```powershell
$env:CORTEX_VAULT_ADDR="<vault-addr>"
$env:CORTEX_VAULT_TOKEN="<vault-token>"
$env:CORTEX_VAULT_KV_MOUNT="<kv-mount>"
$env:CORTEX_VAULT_ENV="<env>"
$env:CORTEX_VAULT_PATH_PREFIX="<path-prefix>"

$env:VAULT_ADDR=$env:CORTEX_VAULT_ADDR
$env:VAULT_TOKEN=$env:CORTEX_VAULT_TOKEN
```

Warning:

- Vault dev mode is insecure.
- Vault dev mode stores data in memory only.
- Restarting the container loses all stored data.
- Never use dev mode in production.

## Enable Engines

Use the Vault CLI inside the container if the CLI is not installed locally:

```powershell
docker exec -e VAULT_ADDR=$env:VAULT_ADDR -e VAULT_TOKEN=$env:VAULT_TOKEN cortex-vault `
  vault secrets enable -path=$env:CORTEX_VAULT_KV_MOUNT -version=2 kv

docker exec -e VAULT_ADDR=$env:VAULT_ADDR -e VAULT_TOKEN=$env:VAULT_TOKEN cortex-vault `
  vault secrets enable transit

docker exec -e VAULT_ADDR=$env:VAULT_ADDR -e VAULT_TOKEN=$env:VAULT_TOKEN cortex-vault `
  vault write -f transit/keys/cortex-gateway
```

## Configuration Rule

The active KV mount, environment, and path prefix must come from shared architecture-level configuration or exported environment variables. Do not hardcode them in kept scripts.

Recommended variables:

- `CORTEX_VAULT_ADDR`
- `CORTEX_VAULT_TOKEN`
- `CORTEX_VAULT_KV_MOUNT`
- `CORTEX_VAULT_ENV`
- `CORTEX_VAULT_PATH_PREFIX`

Service-specific overrides remain available when needed:

- `CORTEX_GATEWAY_VAULT_*`
- `CORTEX_MCP_VAULT_*`

## Path Layout

### Shared provider keys

- `<kv-mount>/<path-prefix>/<env>/providers/openai`
- `<kv-mount>/<path-prefix>/<env>/providers/anthropic`
- `<kv-mount>/<path-prefix>/<env>/providers/google`

### Internal service secrets

- `<kv-mount>/<path-prefix>/<env>/internal/gateway`
- `<kv-mount>/<path-prefix>/<env>/internal/mcp`

### Future tenant BYOK layout

- `<kv-mount>/<path-prefix>/<env>/tenants/<tenant-id>/providers/openai`
- `<kv-mount>/<path-prefix>/<env>/tenants/<tenant-id>/providers/anthropic`
- `<kv-mount>/<path-prefix>/<env>/tenants/<tenant-id>/providers/google`

### Transit key

- `transit/keys/cortex-gateway`

Important:

- Sensitive values go in secret values, not path names.
- Do not encode emails, full customer names, or raw tokens in path names.

## Supported helper

Use the repo utility for local seeding instead of ad hoc hardcoded commands:

- [seed_vault.ps1](C:/Users/shakt/projects/Codex/Cortex-Codex/cortex/scripts/seed_vault.ps1)

## One-pass key seeding

### 1. Set shared Vault config

```powershell
$env:CORTEX_VAULT_ADDR="http://127.0.0.1:8200"
$env:CORTEX_VAULT_TOKEN="cortex-local-root"
$env:CORTEX_VAULT_KV_MOUNT="secret"
$env:CORTEX_VAULT_ENV="local"
$env:CORTEX_VAULT_PATH_PREFIX="cortex"

$env:VAULT_ADDR=$env:CORTEX_VAULT_ADDR
$env:VAULT_TOKEN=$env:CORTEX_VAULT_TOKEN
```

### 2. Set internal shared tokens

```powershell
$env:CORTEX_GATEWAY_STATIC_TOKENS_JSON='[{"token":"replace-me","subjectId":"demo-user","tenantId":"demo-tenant","userId":"demo-user","organizationId":"demo-org","roles":["developer"]}]'
$env:CORTEX_GATEWAY_MCP_INTERNAL_TOKEN="replace-me"
```

### 3. Export provider keys

```powershell
$env:GOOGLE_API_KEY="<google-key>"
$env:OPENAI_API_KEY="<openai-key>"
$env:ANTHROPIC_API_KEY="<anthropic-key>"
```

### 4. Seed internal and provider secrets

```powershell
& "C:\Users\shakt\projects\Codex\Cortex-Codex\cortex\scripts\seed_vault.ps1" -SeedInternal
& "C:\Users\shakt\projects\Codex\Cortex-Codex\cortex\scripts\seed_vault.ps1" -SeedProviders -Providers google
```

Seed all three shared providers when needed:

```powershell
& "C:\Users\shakt\projects\Codex\Cortex-Codex\cortex\scripts\seed_vault.ps1" -SeedProviders -Providers google,openai,anthropic
```

### 5. Refresh live services

```powershell
cd C:\Users\shakt\projects\Codex\Cortex-Codex\cortex\packages\cortex-gateway
docker compose restart mcp gateway
```

Examples:

```powershell
.\scripts\seed_vault.ps1 -SeedInternal
.\scripts\seed_vault.ps1 -SeedProviders -Providers google
.\scripts\seed_vault.ps1 -SeedProviders -Providers google,openai,anthropic
```

The script reads secrets from exported environment variables only and writes to the configured Vault mount/path.

## What Gateway Should Read

Gateway should read at runtime:

- provider API keys from `<kv-mount>/<path-prefix>/<env>/providers/*`
- internal service secrets from `<kv-mount>/<path-prefix>/<env>/internal/*`
- later tenant BYOK from `<kv-mount>/<path-prefix>/<env>/tenants/<tenant-id>/providers/*`
- later transit operations through `transit/cortex-gateway`

Gateway should not require provider keys to be present in `.env` once Vault integration is active.

## What Stays In `.env`

Keep only wiring and local runtime configuration in `.env`:

- `CORTEX_VAULT_ADDR`
- `CORTEX_VAULT_TOKEN`
- `CORTEX_VAULT_KV_MOUNT`
- `CORTEX_VAULT_TRANSIT_MOUNT`
- `CORTEX_VAULT_ENV`
- `CORTEX_VAULT_PATH_PREFIX`
- service-specific overrides only when needed
- Redis URL
- Postgres URL
- MCP URLs
- host/port values
- feature flags

Local-only exception:

- a dev Vault token may live in an untracked local `.env` temporarily
- prefer a shell/session environment variable over file storage when possible

## What Must Never Stay In `.env`

Never keep these in `.env`, compose files, build args, committed config, or logs:

- OpenAI API keys
- Anthropic API keys
- Google API keys
- tenant BYOK secrets
- long-lived internal shared secrets
- decrypted envelope plaintext
- production Vault root/admin tokens

## Recommended Next Integration Step

When gateway code is wired to Vault, use this contract:

1. Gateway reads provider keys and internal tokens from KV v2.
2. Gateway stores only secret references or encrypted envelopes in DB.
3. Gateway uses Transit for envelope encryption/decryption.
4. Gateway never logs decrypted secret values.
5. Gateway health/readiness may report Vault enabled/reachable, but never secret contents.

## Quick Rebuild Routine

If local Vault dev mode is restarted:

1. start the container again
2. export `CORTEX_VAULT_*`
3. re-enable the configured KV mount and `transit`
4. rerun `scripts\seed_vault.ps1`
5. restart or rerun services against the restored local secrets
