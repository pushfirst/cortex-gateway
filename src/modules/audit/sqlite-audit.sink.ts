import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { AUDIT_SINK } from "../../common/tokens";
import { SqliteService } from "../../database/sqlite.service";
import { AuditEvent, AuditSink } from "./audit.types";

@Injectable()
export class SqliteAuditSink implements AuditSink {
  constructor(private readonly sqlite: SqliteService) {}

  record(event: AuditEvent): AuditEvent {
    const auditId = event.auditId || randomUUID();
    this.sqlite
      .connection()
      .prepare(
        `
        INSERT INTO audit_events (audit_id, event_type, subject_id, tenant_id, target, decision, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        auditId,
        event.eventType,
        event.subjectId,
        event.tenantId,
        event.target,
        event.decision,
        JSON.stringify(event.metadata)
      );
    return { ...event, auditId };
  }
}

export const auditSinkProvider = {
  provide: AUDIT_SINK,
  useExisting: SqliteAuditSink
};
