export interface AuditEvent {
  auditId: string;
  eventType: string;
  subjectId: string;
  tenantId: string;
  target: string;
  decision: "allowed" | "rejected";
  metadata: Record<string, unknown>;
}

export interface AuditSink {
  record(event: AuditEvent): AuditEvent;
}
