export interface CallerContext {
  subjectId: string;
  authSource: "static_token" | "trusted_local";
  traceId: string;
  tenantId?: string;
  userId?: string;
  organizationId?: string;
  roles: string[];
}

export interface AuthProvider {
  authenticate(input: { headers: Record<string, string | string[] | undefined>; metadata?: Record<string, unknown> }): Promise<CallerContext>;
}
