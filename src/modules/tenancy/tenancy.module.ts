import { Module } from "@nestjs/common";
import { TENANT_RESOLVER } from "../../common/tokens";
import { DefaultTenantResolver } from "./default-tenant.resolver";

@Module({
  providers: [DefaultTenantResolver, { provide: TENANT_RESOLVER, useExisting: DefaultTenantResolver }],
  exports: [TENANT_RESOLVER]
})
export class TenancyModule {}
