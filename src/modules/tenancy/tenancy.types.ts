import { CallerContext } from "../auth/auth.types";

export interface TenantContext {
  tenantId: string;
  subjectId: string;
  userId?: string;
  organizationId?: string;
}

export interface TenantResolver {
  resolve(input: { caller: CallerContext; requestedTenantId?: string }): TenantContext;
}
