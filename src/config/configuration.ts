import { randomUUID } from "node:crypto";

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function numberValue(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  return Number.parseInt(value, 10);
}

function parseStaticTokens(): StaticTokenConfig[] {
  const raw = process.env.CORTEX_GATEWAY_STATIC_TOKENS_JSON;
  if (raw) return JSON.parse(raw) as StaticTokenConfig[];
  return [
    {
      token: process.env.CORTEX_GATEWAY_DEV_TOKEN ?? "replace-me",
      subjectId: "demo-user",
      tenantId: "demo-tenant",
      userId: "demo-user",
      organizationId: "demo-org",
      roles: ["developer"]
    }
  ];
}

export interface StaticTokenConfig {
  token: string;
  subjectId: string;
  tenantId?: string;
  userId?: string;
  organizationId?: string;
  roles?: string[];
}

export interface GatewayConfiguration {
  gateway: {
    name: string;
    environment: string;
    host: string;
    port: number;
    instanceId: string;
  };
  database: {
    sqlitePath: string;
  };
  auth: {
    mode: "static_token" | "trusted_local";
    allowAnonymous: boolean;
    staticTokens: StaticTokenConfig[];
  };
  tenancy: {
    defaultTenantId?: string;
    requireTenant: boolean;
  };
  rateLimit: {
    enabled: boolean;
    requestsPerMinute: number;
    burst: number;
  };
  admission: {
    maxBodyBytes: number;
    maxPromptChars: number;
    allowedTargets: string[];
  };
  secrets: {
    cipher: "local_envelope";
  };
  targets: Array<{
    name: string;
    kind: "mcp" | "bench" | "reporting";
    url: string;
    enabled: boolean;
  }>;
}

export const configuration = (): GatewayConfiguration => ({
  gateway: {
    name: process.env.CORTEX_GATEWAY_NAME ?? "cortex-gateway",
    environment: process.env.CORTEX_GATEWAY_ENVIRONMENT ?? "local",
    host: process.env.CORTEX_GATEWAY_HOST ?? "127.0.0.1",
    port: numberValue(process.env.CORTEX_GATEWAY_PORT, 8080),
    instanceId: process.env.CORTEX_GATEWAY_INSTANCE_ID ?? randomUUID()
  },
  database: {
    sqlitePath: process.env.CORTEX_GATEWAY_SQLITE_PATH ?? "./artifacts/gateway.sqlite"
  },
  auth: {
    mode: (process.env.CORTEX_GATEWAY_AUTH_MODE as "static_token" | "trusted_local") ?? "static_token",
    allowAnonymous: bool(process.env.CORTEX_GATEWAY_ALLOW_ANONYMOUS, false),
    staticTokens: parseStaticTokens()
  },
  tenancy: {
    defaultTenantId: process.env.CORTEX_GATEWAY_DEFAULT_TENANT_ID ?? "demo-tenant",
    requireTenant: bool(process.env.CORTEX_GATEWAY_REQUIRE_TENANT, true)
  },
  rateLimit: {
    enabled: bool(process.env.CORTEX_GATEWAY_RATE_LIMIT_ENABLED, true),
    requestsPerMinute: numberValue(process.env.CORTEX_GATEWAY_REQUESTS_PER_MINUTE, 120),
    burst: numberValue(process.env.CORTEX_GATEWAY_RATE_LIMIT_BURST, 20)
  },
  admission: {
    maxBodyBytes: numberValue(process.env.CORTEX_GATEWAY_MAX_BODY_BYTES, 1_048_576),
    maxPromptChars: numberValue(process.env.CORTEX_GATEWAY_MAX_PROMPT_CHARS, 32_000),
    allowedTargets: (process.env.CORTEX_GATEWAY_ALLOWED_TARGETS ?? "mcp,bench")
      .split(",")
      .map((target) => target.trim())
      .filter(Boolean)
  },
  secrets: {
    cipher: "local_envelope"
  },
  targets: [
    {
      name: "mcp",
      kind: "mcp",
      url: process.env.CORTEX_GATEWAY_MCP_URL ?? "http://127.0.0.1:8001/mcp",
      enabled: true
    },
    {
      name: "bench",
      kind: "bench",
      url: process.env.CORTEX_GATEWAY_BENCH_URL ?? "http://127.0.0.1:8090",
      enabled: bool(process.env.CORTEX_GATEWAY_BENCH_ENABLED, false)
    }
  ]
});
