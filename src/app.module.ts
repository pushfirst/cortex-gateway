import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { configuration } from "./config/configuration";
import { DatabaseModule } from "./database/database.module";
import { AuthModule } from "./modules/auth/auth.module";
import { TenancyModule } from "./modules/tenancy/tenancy.module";
import { RateLimitModule } from "./modules/rate-limit/rate-limit.module";
import { AdmissionModule } from "./modules/admission/admission.module";
import { SecretEnvelopeModule } from "./modules/secret-envelope/secret-envelope.module";
import { CredentialVaultModule } from "./modules/credential-vault/credential-vault.module";
import { AuditModule } from "./modules/audit/audit.module";
import { FanoutModule } from "./modules/fanout/fanout.module";
import { HealthModule } from "./modules/health/health.module";
import { GatewayModule } from "./modules/gateway/gateway.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration]
    }),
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
})
export class AppModule {}
