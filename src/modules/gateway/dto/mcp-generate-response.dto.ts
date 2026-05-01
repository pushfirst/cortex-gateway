export interface McpGenerateResponseDto {
  gateway: {
    auditId: string;
    tenantId: string;
    subjectId: string;
    targetUrl: string;
  };
  cortex: unknown;
}

