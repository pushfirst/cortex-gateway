import { INestApplication, ValidationPipe } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import request = require("supertest");
import { randomUUID } from "node:crypto";
import { DatabaseModule } from "../src/database/database.module";
import { RedisModule } from "../src/infra/redis/redis.module";
import { AuthModule } from "../src/modules/auth/auth.module";
import { TenancyModule } from "../src/modules/tenancy/tenancy.module";
import { RateLimitModule } from "../src/modules/rate-limit/rate-limit.module";
import { AdmissionModule } from "../src/modules/admission/admission.module";
import { SecretEnvelopeModule } from "../src/modules/secret-envelope/secret-envelope.module";
import { CredentialVaultModule } from "../src/modules/credential-vault/credential-vault.module";
import { AuditModule } from "../src/modules/audit/audit.module";
import { FanoutModule } from "../src/modules/fanout/fanout.module";
import { HealthModule } from "../src/modules/health/health.module";
import { UsageModule } from "../src/modules/usage/usage.module";
import { GatewayModule } from "../src/modules/gateway/gateway.module";

function testConfig() {
  return {
    gateway: { environment: "test", host: "127.0.0.1", port: 0, instanceId: randomUUID() },
    database: {
      backend: "sqlite",
      sqlitePath: `./.tmp-test-runtime/http-${randomUUID()}.sqlite`,
      postgresUrl: "postgresql://unused",
      postgresSchema: "public"
    },
    auth: {
      mode: "static_token",
      allowAnonymous: false,
      staticTokens: [{ token: "secret", subjectId: "user-1", tenantId: "tenant-1", roles: ["developer"] }]
    },
    vault: {
      enabled: false,
      addr: "http://127.0.0.1:8200",
      token: undefined,
      kvMount: "kv",
      transitMount: "transit",
      environment: "test",
      pathPrefix: "cortex",
      cacheTtlSeconds: 30,
      connectTimeoutMs: 1000
    },
    tenancy: { defaultTenantId: "tenant-1", requireTenant: true },
    rateLimit: { enabled: true, requestsPerMinute: 120, burst: 20 },
    redis: { enabled: false, url: "redis://127.0.0.1:6379", keyPrefix: "test", authCacheTtlSeconds: 300, connectTimeoutMs: 1000 },
    quota: { enabled: false, dailyRequestLimit: 0, dailyTokenLimit: 0, dailyCostUsdLimit: 0 },
    admission: { maxBodyBytes: 1024 * 1024, maxPromptChars: 32000, allowedTargets: ["mcp"] },
    mcp: { runUrl: "http://127.0.0.1:8000/run", internalToken: "internal-secret", requestTimeoutMs: 1000 },
    secrets: { cipher: "local_envelope" },
    targets: [
      {
        name: "mcp",
        kind: "mcp",
        url: "http://127.0.0.1:8001/mcp",
        runUrl: "http://127.0.0.1:8000/run",
        enabled: true
      }
    ]
  };
}

describe("Gateway HTTP", () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [testConfig], ignoreEnvFile: true }),
        DatabaseModule,
        RedisModule,
        AuthModule,
        TenancyModule,
        RateLimitModule,
        AdmissionModule,
        SecretEnvelopeModule,
        CredentialVaultModule,
        AuditModule,
        FanoutModule,
        HealthModule,
        UsageModule,
        GatewayModule
      ]
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it("admits a request through HTTP", async () => {
    const response = await request(app.getHttpServer())
      .post("/admit")
      .set("Authorization", "Bearer secret")
      .send({ target: "mcp", prompt: "hello" })
      .expect(201);
    expect(response.body.ok).toBe(true);
    expect(response.body.data.tenantId).toBe("tenant-1");
  });

  it("returns health", async () => {
    const response = await request(app.getHttpServer()).get("/health").expect(200);
    expect(response.body.ok).toBe(true);
    expect(response.body.data.targets).toContain("mcp");
    expect(response.body.data.redis.enabled).toBe(false);
    expect(response.body.data.database.backend).toBe("sqlite");
    expect(response.body.data.vault.enabled).toBe(false);
  });

  it("executes MCP generate through gateway fanout", async () => {
    const fetchPayload = { ok: true, data: { response: "pong" }, error: null };
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(fetchPayload)
    } as Response);
    try {
      const response = await request(app.getHttpServer())
        .post("/v1/mcp/generate")
        .set("Authorization", "Bearer secret")
        .send({ prompt: "hello", provider: "google" })
        .expect(201);
      expect(response.body.ok).toBe(true);
      expect(response.body.data.gateway.tenantId).toBe("tenant-1");
      expect(response.body.data.cortex.data.response).toBe("pong");
      const [, init] = fetchMock.mock.calls[0];
      expect(init?.headers).toMatchObject({ Authorization: "Bearer internal-secret" });
    } finally {
      fetchMock.mockRestore();
    }
  });
});

