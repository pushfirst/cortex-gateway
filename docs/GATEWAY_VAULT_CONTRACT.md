# Gateway Vault Config Contract

This note defines the intended configuration contract between `cortex-gateway` and Vault.

## Runtime Env Flags

Preferred shared wiring:

- `CORTEX_VAULT_ADDR`
- `CORTEX_VAULT_TOKEN`
- `CORTEX_VAULT_KV_MOUNT`
- `CORTEX_VAULT_TRANSIT_MOUNT`
- `CORTEX_VAULT_ENV`
- `CORTEX_VAULT_PATH_PREFIX`

Gateway-specific overrides remain available when needed:

- `CORTEX_GATEWAY_VAULT_ADDR`
- `CORTEX_GATEWAY_VAULT_TOKEN`
- `CORTEX_GATEWAY_VAULT_KV_MOUNT`
- `CORTEX_GATEWAY_VAULT_TRANSIT_MOUNT`
- `CORTEX_GATEWAY_VAULT_ENV`
- `CORTEX_GATEWAY_VAULT_PATH_PREFIX`

These flags are wiring only. They are not the provider secrets themselves.

## Read Contract

### Shared provider credentials

Gateway-related runtime reads use config-driven paths of the form:

- `<kv-mount>/data/<path-prefix>/<env>/providers/openai`
- `<kv-mount>/data/<path-prefix>/<env>/providers/anthropic`
- `<kv-mount>/data/<path-prefix>/<env>/providers/google`

Expected payload shape:

```json
{
  "api_key": "..."
}
```

### Internal service secrets

Gateway-related runtime reads use:

- `<kv-mount>/data/<path-prefix>/<env>/internal/gateway`
- `<kv-mount>/data/<path-prefix>/<env>/internal/mcp`

Expected payload examples:

```json
{
  "static_token": "..."
}
```

```json
{
  "internal_token": "..."
}
```

### Future tenant BYOK

Gateway resolves tenant-scoped BYOK from:

- `<kv-mount>/data/<path-prefix>/<env>/tenants/<tenant-id>/providers/openai`
- `<kv-mount>/data/<path-prefix>/<env>/tenants/<tenant-id>/providers/anthropic`
- `<kv-mount>/data/<path-prefix>/<env>/tenants/<tenant-id>/providers/google`

Expected payload shape:

```json
{
  "api_key": "..."
}
```

## Envelope Contract

For encrypted secret-envelope storage later:

- gateway uses `transit/encrypt/cortex-gateway`
- gateway uses `transit/decrypt/cortex-gateway`
- DB stores only Vault ciphertext or encrypted envelope payloads
- DB never stores provider key plaintext

## Logging Rules

Gateway must never log:

- Vault secret values
- decrypted provider keys
- tenant BYOK plaintext
- internal service secret plaintext
- full Vault tokens

Allowed operational logs:

- secret path category
- tenant id if non-sensitive in current environment
- provider name
- success/failure of retrieval
- retry/readiness state

## Health/Readiness Rules

Allowed health output:

- Vault enabled/disabled
- Vault reachable/unreachable
- KV mount configured/misconfigured
- Transit mount configured/misconfigured

Disallowed health output:

- raw secret values
- token material
- secret payload previews

## Build Rules

Never pass provider keys or Vault root/admin tokens through:

- Docker build args
- committed compose files
- image labels
- test fixtures
- static example configs

Use runtime injection only.
