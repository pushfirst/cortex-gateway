import { Module } from "@nestjs/common";
import { SqliteAuditSink, auditSinkProvider } from "./sqlite-audit.sink";

@Module({
  providers: [SqliteAuditSink, auditSinkProvider],
  exports: [auditSinkProvider]
})
export class AuditModule {}
