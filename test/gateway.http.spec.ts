import { INestApplication, ValidationPipe } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { Test } from "@nestjs/testing";
import request = require("supertest");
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
import { HealthModule } from "../src/modules/health/health.module";
import { GatewayModule } from "../src/modules/gateway/gateway.module";

function testConfig() {
  return {
    gateway: { environment: "test", host: "127.0.0.1", port: 0, instanceId: randomUUID() },
    database: { sqlitePath: `./.tmp-test-runtime/http-${randomUUID()}.sqlite` },
    auth: {
      mode: "static_token",
      allowAnonymous: false,
      staticTokens: [{ token: "secret", subjectId: "user-1", tenantId: "tenant-1", roles: ["developer"] }]
    },
    tenancy: { defaultTenantId: "tenant-1", requireTenant: true },
    rateLimit: { enabled: true, requestsPerMinute: 120, burst: 20 },
    admission: { maxBodyBytes: 1024 * 1024, maxPromptChars: 32000, allowedTargets: ["mcp"] },
    secrets: { cipher: "local_envelope" },
    targets: [{ name: "mcp", kind: "mcp", url: "http://127.0.0.1:8001/mcp", enabled: true }]
  };
}

describe("Gateway HTTP", () => {
  let app: INestApplication;

  beforeEach(async () => {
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
        HealthModule,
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
  });
});
