import { Module } from "@nestjs/common";
import { AdmissionModule } from "../admission/admission.module";
import { AuditModule } from "../audit/audit.module";
import { AuthModule } from "../auth/auth.module";
import { CredentialVaultModule } from "../credential-vault/credential-vault.module";
import { FanoutModule } from "../fanout/fanout.module";
import { RateLimitModule } from "../rate-limit/rate-limit.module";
import { TenancyModule } from "../tenancy/tenancy.module";
import { UsageModule } from "../usage/usage.module";
import { GatewayController } from "./gateway.controller";
import { GatewayService } from "./gateway.service";

@Module({
  imports: [
    AuthModule,
    TenancyModule,
    RateLimitModule,
    AdmissionModule,
    AuditModule,
    FanoutModule,
    CredentialVaultModule,
    UsageModule
  ],
  controllers: [GatewayController],
  providers: [GatewayService],
  exports: [GatewayService]
})
export class GatewayModule {}
