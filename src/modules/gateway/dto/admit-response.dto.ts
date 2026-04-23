export interface AdmitResponseDto {
  allowed: boolean;
  target: string;
  targetUrl: string;
  subjectId: string;
  tenantId: string;
  organizationId?: string;
  userId?: string;
  auditId: string;
  credentialReferencePresent: boolean;
}
