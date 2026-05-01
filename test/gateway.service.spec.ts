import { Test } from "@nestjs/testing";
import { ConfigModule } from "@nestjs/config";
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
import { UsageModule } from "../src/modules/usage/usage.module";
import { GatewayModule } from "../src/modules/gateway/gateway.module";
import { GatewayService } from "../src/modules/gateway/gateway.service";
import { GatewayError } from "../src/common/errors";
import { InMemoryRateLimiter } from "../src/modules/rate-limit/in-memory-rate-limiter";
import { StaticTokenAuthProvider } from "../src/modules/auth/static-token-auth.provider";
import { LocalEnvelopeCipher } from "../src/modules/secret-envelope/local-envelope.cipher";

function testConfig() {
  return {
    gateway: { environment: "test", host: "127.0.0.1", port: 0, instanceId: randomUUID() },
    database: {
      backend: "sqlite",
      sqlitePath: `./.tmp-test-runtime/gateway-${randomUUID()}.sqlite`,
      postgresUrl: "postgresql://unused",
      postgresSchema: "public"
    },
    auth: {
      mode: "static_token",
      allowAnonymous: false,
      staticTokens: [
        {
          token: "secret",
          subjectId: "user-1",
          tenantId: "tenant-1",
          userId: "user-1",
          organizationId: "org-1",
          roles: ["developer"]
        }
      ]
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

async function makeGatewayService(): Promise<GatewayService> {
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
      UsageModule,
      GatewayModule
    ]
  }).compile();
  await moduleRef.init();
  return moduleRef.get(GatewayService);
}

describe("GatewayService", () => {
  it("admits an authorized request", async () => {
    const service = await makeGatewayService();
    const decision = await service.admit({
      request: { target: "mcp", prompt: "hello" },
      headers: { authorization: "Bearer secret" },
      rawBodySize: 20
    });
    expect(decision.allowed).toBe(true);
    expect(decision.tenantId).toBe("tenant-1");
    expect(decision.target).toBe("mcp");
    expect(decision.targetUrl).toContain("/mcp");
  });

  it("forwards admitted MCP generate calls with gateway identity context", async () => {
    const service = await makeGatewayService();
    const fetchPayload = { ok: true, data: { response: "hello", usage: { total_tokens: 42, cost_usd: 0.001 } }, error: null };
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(fetchPayload)
    } as Response);
    try {
      const result = await service.executeMcpGenerate({
        request: { prompt: "hello", provider: "google", credentialKeyName: "default" },
        headers: { authorization: "Bearer secret" },
        rawBodySize: 20
      });
      expect(result.gateway.tenantId).toBe("tenant-1");
      expect(result.cortex).toEqual({ ok: true, data: { response: "hello", usage: { total_tokens: 42, cost_usd: 0.001 } }, error: null });
      const [, init] = fetchMock.mock.calls[0];
      expect(init?.headers).toMatchObject({ Authorization: "Bearer internal-secret" });
      const body = JSON.parse(String(init?.body));
      expect(body.metadata.gateway_subject_id).toBe("user-1");
      expect(body.metadata.gateway_tenant_id).toBe("tenant-1");
      expect(body.byok).toEqual({ provider: "google", key_name: "default" });
      expect(body.metadata.gateway_audit_id).toBeTruthy();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("rejects missing auth", async () => {
    const service = await makeGatewayService();
    await expect(
      service.admit({
        request: { target: "mcp", prompt: "hello" },
        headers: {},
        rawBodySize: 20
      })
    ).rejects.toThrow(GatewayError);
  });

  it("rejects disallowed targets", async () => {
    const service = await makeGatewayService();
    await expect(
      service.admit({
        request: { target: "admin", prompt: "hello" },
        headers: { authorization: "Bearer secret" },
        rawBodySize: 20
      })
    ).rejects.toThrow("Requested target is not allowed.");
  });
});

describe("Security seams", () => {
  it("redis rate limiter uses sliding-window snapshots", async () => {
    const { RedisRateLimiter } = require("../src/modules/rate-limit/redis-rate-limiter");
    const limiter = new RedisRateLimiter(
      {
        get: (key: string, fallback: unknown) => {
          const values: Record<string, unknown> = {
            "rateLimit.enabled": true,
            "rateLimit.requestsPerMinute": 1,
            "rateLimit.burst": 0
          };
          return values[key] ?? fallback;
        }
      } as never,
      {
        isEnabled: () => true,
        isReady: () => true,
        key: (parts: string[]) => parts.join(":"),
        recordSlidingWindowHit: async () => ({ count: 2, oldestTimestampMs: Date.now() - 30_000 })
      } as never
    );
    const auth = new StaticTokenAuthProvider(
      { get: (key: string) => key === "tenancy.defaultTenantId" ? "tenant-1" : [{ token: "secret", subjectId: "user-1", tenantId: "tenant-1" }] } as never,
      { get: async () => null, set: async () => undefined } as never,
      { getGatewayStaticTokenRecord: async () => null } as never
    );
    const caller = await auth.authenticate({ headers: { authorization: "Bearer secret" } });
    const decision = await limiter.evaluate({ caller, target: "mcp" });
    expect(decision.allowed).toBe(false);
    expect(decision.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("rate limiter honors burst budget", async () => {
    const limiter = new InMemoryRateLimiter({
      get: (key: string, fallback: unknown) => {
        const values: Record<string, unknown> = {
          "rateLimit.enabled": true,
          "rateLimit.requestsPerMinute": 1,
          "rateLimit.burst": 1
        };
        return values[key] ?? fallback;
      }
    } as never);
    const auth = new StaticTokenAuthProvider(
      { get: (key: string) => key === "tenancy.defaultTenantId" ? "tenant-1" : [{ token: "secret", subjectId: "user-1", tenantId: "tenant-1" }] } as never,
      { get: async () => null, set: async () => undefined } as never,
      { getGatewayStaticTokenRecord: async () => null } as never
    );
    const caller = await auth.authenticate({ headers: { authorization: "Bearer secret" } });
    expect((await limiter.evaluate({ caller, target: "mcp" })).allowed).toBe(true);
    expect((await limiter.evaluate({ caller, target: "mcp" })).allowed).toBe(true);
    expect((await limiter.evaluate({ caller, target: "mcp" })).allowed).toBe(false);
  });

  it("static auth can fall back to Vault token record", async () => {
    const auth = new StaticTokenAuthProvider(
      { get: (key: string) => key === "auth.staticTokens" ? [] : key === "tenancy.defaultTenantId" ? "tenant-1" : undefined } as never,
      { get: async () => null, set: async () => undefined } as never,
      {
        getGatewayStaticTokenRecord: async () => ({
          staticToken: "vault-secret",
          subjectId: "vault-user",
          tenantId: "tenant-1",
          roles: ["developer"]
        })
      } as never
    );
    const caller = await auth.authenticate({ headers: { authorization: "Bearer vault-secret" } });
    expect(caller.subjectId).toBe("vault-user");
    expect(caller.tenantId).toBe("tenant-1");
  });

  it("secret envelope rejects context mismatch", () => {
    const cipher = new LocalEnvelopeCipher();
    const envelope = cipher.encrypt("provider-key", { tenantId: "tenant-1", provider: "openai" });
    expect(cipher.decrypt(envelope, { tenantId: "tenant-1", provider: "openai" })).toBe("provider-key");
    expect(() => cipher.decrypt(envelope, { tenantId: "tenant-2", provider: "openai" })).toThrow(
      "Secret envelope context mismatch."
    );
  });
});


