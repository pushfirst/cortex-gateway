# Cortex Gateway Runbook

## Local Run

```bash
npm install
npm run start:dev
```

## Health

- `GET /health`
- `GET /ready`

## Admission Smoke

```bash
curl -X POST http://127.0.0.1:8080/admit \
  -H "Authorization: Bearer replace-me" \
  -H "Content-Type: application/json" \
  -d "{\"target\":\"mcp\",\"prompt\":\"hello\"}"
```

Expected result:

- `allowed: true`
- tenant/user context included
- selected target included
- no secrets included

## Production Notes

- Put gateway in front of MCP, bench, and future portal APIs.
- Keep downstream services private/internal where possible.
- Use gateway audit events for incident review.
- Use managed secret providers for tenant/provider credentials before public hosted traffic.
