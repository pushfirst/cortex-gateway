import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { GatewayError } from "../../common/errors";
import { TenantContext, TenantResolver } from "./tenancy.types";
import { CallerContext } from "../auth/auth.types";

@Injectable()
export class DefaultTenantResolver implements TenantResolver {
  constructor(private readonly config: ConfigService) {}

  resolve(input: { caller: CallerContext; requestedTenantId?: string }): TenantContext {
    const tenantId = input.requestedTenantId ?? input.caller.tenantId ?? this.config.get<string>("tenancy.defaultTenantId");
    if (this.config.get<boolean>("tenancy.requireTenant", true) && !tenantId) {
      throw new GatewayError("tenant_required", "Tenant context is required.");
    }
    return {
      tenantId: tenantId ?? "local",
      subjectId: input.caller.subjectId,
      userId: input.caller.userId,
      organizationId: input.caller.organizationId
    };
  }
}
