import { Test } from "@nestjs/testing";
import { ConfigModule } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import { DatabaseModule } from "../src/database/database.module";
import { AuthModule } from "../src/modules/auth/auth.module";
import { TenancyModule } from "../src/modules/tenancy/tenancy.module";
import { RateLimitModule } from "../src/modules/rate-limit/rate-limit.module";
import { AdmissionModule } from "../src/modules/admission/admission.module";
import { SecretEnvelopeModule } from "../src/modules/secret-envelope/secret-envelope.module";
import { CredentialVaultModule } from "../src/modules/credential-vault/credential-vault.module";
import { AuditModule } from "../src/modules/audit/audit.module";
import { FanoutModule } from "../src/modules/fanout/fanout.module";
import { GatewayModule } from "../src/modules/gateway/gateway.module";
import { GatewayService } from "../src/modules/gateway/gateway.service";
import { GatewayError } from "../src/common/errors";
import { InMemoryRateLimiter } from "../src/modules/rate-limit/in-memory-rate-limiter";
import { StaticTokenAuthProvider } from "../src/modules/auth/static-token-auth.provider";
import { LocalEnvelopeCipher } from "../src/modules/secret-envelope/local-envelope.cipher";

function testConfig() {
  return {
    gateway: { environment: "test", host: "127.0.0.1", port: 0, instanceId: randomUUID() },
    database: { sqlitePath: `./.tmp-test-runtime/gateway-${randomUUID()}.sqlite` },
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
    tenancy: { defaultTenantId: "tenant-1", requireTenant: true },
    rateLimit: { enabled: true, requestsPerMinute: 120, burst: 20 },
    admission: { maxBodyBytes: 1024 * 1024, maxPromptChars: 32000, allowedTargets: ["mcp"] },
    secrets: { cipher: "local_envelope" },
    targets: [{ name: "mcp", kind: "mcp", url: "http://127.0.0.1:8001/mcp", enabled: true }]
  };
}

async function makeGatewayService(): Promise<GatewayService> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, load: [testConfig], ignoreEnvFile: true }),
      DatabaseModule,
      AuthModule,
      TenancyModule,
      RateLimitModule,
      AdmissionModule,
      SecretEnvelopeModule,
      CredentialVaultModule,
      AuditModule,
      FanoutModule,
      GatewayModule
    ]
  }).compile();
  await moduleRef.init();
  return moduleRef.get(GatewayService);
}

describe("GatewayService", () => {
  it("admits an authorized request", async () => {
    const service = await makeGatewayService();
    const decision = service.admit({
      request: { target: "mcp", prompt: "hello" },
      headers: { authorization: "Bearer secret" },
      rawBodySize: 20
    });
    expect(decision.allowed).toBe(true);
    expect(decision.tenantId).toBe("tenant-1");
    expect(decision.target).toBe("mcp");
    expect(decision.targetUrl).toContain("/mcp");
  });

  it("rejects missing auth", async () => {
    const service = await makeGatewayService();
    expect(() =>
      service.admit({
        request: { target: "mcp", prompt: "hello" },
        headers: {},
        rawBodySize: 20
      })
    ).toThrow(GatewayError);
  });

  it("rejects disallowed targets", async () => {
    const service = await makeGatewayService();
    expect(() =>
      service.admit({
        request: { target: "admin", prompt: "hello" },
        headers: { authorization: "Bearer secret" },
        rawBodySize: 20
      })
    ).toThrow("Requested target is not allowed.");
  });
});

describe("Security seams", () => {
  it("rate limiter honors burst budget", () => {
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
    const auth = new StaticTokenAuthProvider({
      get: () => [{ token: "secret", subjectId: "user-1", tenantId: "tenant-1" }]
    } as never);
    const caller = auth.authenticate({ headers: { authorization: "Bearer secret" } });
    expect(limiter.evaluate({ caller, target: "mcp" }).allowed).toBe(true);
    expect(limiter.evaluate({ caller, target: "mcp" }).allowed).toBe(true);
    expect(limiter.evaluate({ caller, target: "mcp" }).allowed).toBe(false);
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
