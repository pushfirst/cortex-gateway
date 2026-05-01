import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { AuthProvider, CallerContext } from "./auth.types";

@Injectable()
export class TrustedLocalAuthProvider implements AuthProvider {
  async authenticate(input: { metadata?: Record<string, unknown> }): Promise<CallerContext> {
    return {
      subjectId: this.optionalString(input.metadata?.subject_id) ?? "local:trusted",
      authSource: "trusted_local",
      traceId: this.optionalString(input.metadata?.trace_id) ?? randomUUID(),
      tenantId: this.optionalString(input.metadata?.tenant_id),
      userId: this.optionalString(input.metadata?.user_id),
      organizationId: this.optionalString(input.metadata?.organization_id),
      roles: ["local"]
    };
  }

  private optionalString(value: unknown): string | undefined {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  }
}
