import { randomUUID } from "node:crypto";

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function numberValue(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  return Number.parseInt(value, 10);
}

function floatValue(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  return Number.parseFloat(value);
}

function firstNonEmpty(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    if (value !== undefined && value.trim() !== "") {
      return value;
    }
  }
  return undefined;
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
    corsOrigins: string;
  };
  database: {
    backend: "sqlite" | "postgres";
    sqlitePath: string;
    postgresUrl: string;
    postgresSchema: string;
  };
  auth: {
    mode: "static_token" | "trusted_local";
    allowAnonymous: boolean;
    staticTokens: StaticTokenConfig[];
  };
  vault: {
    enabled: boolean;
    addr: string;
    token?: string;
    kvMount: string;
    transitMount: string;
    environment: string;
    pathPrefix: string;
    cacheTtlSeconds: number;
    connectTimeoutMs: number;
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
  redis: {
    enabled: boolean;
    url: string;
    keyPrefix: string;
    authCacheTtlSeconds: number;
    connectTimeoutMs: number;
  };
  quota: {
    enabled: boolean;
    dailyRequestLimit: number;
    dailyTokenLimit: number;
    dailyCostUsdLimit: number;
  };
  admission: {
    maxBodyBytes: number;
    maxPromptChars: number;
    allowedTargets: string[];
  };
  mcp: {
    runUrl: string;
    internalToken: string;
    requestTimeoutMs: number;
  };
  benchRuntime: {
    pythonExecutable: string;
    runnerScriptPath: string;
    workDir: string;
    runtimeDir: string;
    defaultRepetitions: number;
  };
  secrets: {
    cipher: "local_envelope";
  };
  targets: Array<{
    name: string;
    kind: "mcp" | "bench" | "reporting";
    url: string;
    runUrl?: string;
    enabled: boolean;
  }>;
}

export const configuration = (): GatewayConfiguration => ({
  gateway: {
    name: process.env.CORTEX_GATEWAY_NAME ?? "cortex-gateway",
    environment: process.env.CORTEX_GATEWAY_ENVIRONMENT ?? "local",
    host: process.env.CORTEX_GATEWAY_HOST ?? "127.0.0.1",
    port: numberValue(process.env.CORTEX_GATEWAY_PORT, 8080),
    instanceId: process.env.CORTEX_GATEWAY_INSTANCE_ID ?? randomUUID(),
    corsOrigins: process.env.CORTEX_GATEWAY_CORS_ORIGINS ?? 'http://127.0.0.1:3000,http://localhost:3000'
  },
  database: {
    backend: (process.env.CORTEX_GATEWAY_DATABASE_BACKEND as "sqlite" | "postgres") ?? "sqlite",
    sqlitePath: process.env.CORTEX_GATEWAY_SQLITE_PATH ?? "./artifacts/gateway.sqlite",
    postgresUrl:
      process.env.CORTEX_GATEWAY_POSTGRES_URL ?? "postgresql://cortex:cortex-dev-password@127.0.0.1:5432/cortex_gateway",
    postgresSchema: process.env.CORTEX_GATEWAY_POSTGRES_SCHEMA ?? "public"
  },
  auth: {
    mode: (process.env.CORTEX_GATEWAY_AUTH_MODE as "static_token" | "trusted_local") ?? "static_token",
    allowAnonymous: bool(process.env.CORTEX_GATEWAY_ALLOW_ANONYMOUS, false),
    staticTokens: parseStaticTokens()
  },
  vault: {
    enabled: bool(process.env.CORTEX_GATEWAY_VAULT_ENABLED, false),
    addr:
      firstNonEmpty(process.env.CORTEX_GATEWAY_VAULT_ADDR, process.env.CORTEX_VAULT_ADDR, process.env.VAULT_ADDR) ??
      "http://127.0.0.1:8200",
    token: firstNonEmpty(process.env.CORTEX_GATEWAY_VAULT_TOKEN, process.env.CORTEX_VAULT_TOKEN, process.env.VAULT_TOKEN),
    kvMount: firstNonEmpty(process.env.CORTEX_GATEWAY_VAULT_KV_MOUNT, process.env.CORTEX_VAULT_KV_MOUNT) ?? "secret",
    transitMount:
      firstNonEmpty(process.env.CORTEX_GATEWAY_VAULT_TRANSIT_MOUNT, process.env.CORTEX_VAULT_TRANSIT_MOUNT) ?? "transit",
    environment:
      firstNonEmpty(process.env.CORTEX_GATEWAY_VAULT_ENV, process.env.CORTEX_VAULT_ENV, process.env.CORTEX_GATEWAY_ENVIRONMENT) ??
      "local",
    pathPrefix: firstNonEmpty(process.env.CORTEX_GATEWAY_VAULT_PATH_PREFIX, process.env.CORTEX_VAULT_PATH_PREFIX) ?? "cortex",
    cacheTtlSeconds: numberValue(process.env.CORTEX_GATEWAY_VAULT_CACHE_TTL_SECONDS, 30),
    connectTimeoutMs: numberValue(process.env.CORTEX_GATEWAY_VAULT_CONNECT_TIMEOUT_MS, 3000)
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
  redis: {
    enabled: bool(process.env.CORTEX_GATEWAY_REDIS_ENABLED, false),
    url: process.env.CORTEX_GATEWAY_REDIS_URL ?? "redis://127.0.0.1:6379",
    keyPrefix: process.env.CORTEX_GATEWAY_REDIS_KEY_PREFIX ?? "cortex-gateway",
    authCacheTtlSeconds: numberValue(process.env.CORTEX_GATEWAY_AUTH_CACHE_TTL_SECONDS, 300),
    connectTimeoutMs: numberValue(process.env.CORTEX_GATEWAY_REDIS_CONNECT_TIMEOUT_MS, 3000)
  },
  quota: {
    enabled: bool(process.env.CORTEX_GATEWAY_QUOTA_ENABLED, false),
    dailyRequestLimit: numberValue(process.env.CORTEX_GATEWAY_DAILY_REQUEST_LIMIT, 0),
    dailyTokenLimit: numberValue(process.env.CORTEX_GATEWAY_DAILY_TOKEN_LIMIT, 0),
    dailyCostUsdLimit: floatValue(process.env.CORTEX_GATEWAY_DAILY_COST_USD_LIMIT, 0)
  },
  admission: {
    maxBodyBytes: numberValue(process.env.CORTEX_GATEWAY_MAX_BODY_BYTES, 1_048_576),
    maxPromptChars: numberValue(process.env.CORTEX_GATEWAY_MAX_PROMPT_CHARS, 32_000),
    allowedTargets: (process.env.CORTEX_GATEWAY_ALLOWED_TARGETS ?? "mcp,bench")
      .split(",")
      .map((target) => target.trim())
      .filter(Boolean)
  },
  mcp: {
    runUrl: process.env.CORTEX_GATEWAY_MCP_RUN_URL ?? "http://127.0.0.1:8000/run",
    internalToken: process.env.CORTEX_GATEWAY_MCP_INTERNAL_TOKEN ?? "replace-me",
    requestTimeoutMs: numberValue(process.env.CORTEX_GATEWAY_MCP_REQUEST_TIMEOUT_MS, 65_000)
  },
  benchRuntime: {
    pythonExecutable: process.env.CORTEX_GATEWAY_BENCH_PYTHON_EXECUTABLE ?? "python",
    runnerScriptPath: process.env.CORTEX_GATEWAY_BENCH_RUNNER_SCRIPT_PATH ?? "./scripts/website_bench_runner.py",
    workDir: process.env.CORTEX_GATEWAY_BENCH_WORK_DIR ?? "../..",
    runtimeDir: process.env.CORTEX_GATEWAY_BENCH_RUNTIME_DIR ?? "./artifacts/website-bench",
    defaultRepetitions: numberValue(process.env.CORTEX_GATEWAY_BENCH_DEFAULT_REPETITIONS, 3)
  },
  secrets: {
    cipher: "local_envelope"
  },
  targets: [
    {
      name: "mcp",
      kind: "mcp",
      url: process.env.CORTEX_GATEWAY_MCP_URL ?? "http://127.0.0.1:8001/mcp",
      runUrl: process.env.CORTEX_GATEWAY_MCP_RUN_URL ?? "http://127.0.0.1:8000/run",
      enabled: true
    },
    {
      name: "bench",
      kind: "bench",
      url: process.env.CORTEX_GATEWAY_BENCH_URL ?? "http://127.0.0.1:8091",
      enabled: bool(process.env.CORTEX_GATEWAY_BENCH_ENABLED, false)
    },
    {
      name: "reporting",
      kind: "reporting",
      url: process.env.CORTEX_GATEWAY_REPORTING_URL ?? "http://127.0.0.1:3001",
      enabled: bool(process.env.CORTEX_GATEWAY_REPORTING_ENABLED, false)
    }
  ]
});



