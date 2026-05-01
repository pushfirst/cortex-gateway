import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class SqliteService implements OnModuleInit, OnModuleDestroy {
  private db?: DatabaseSync;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const sqlitePath = resolve(this.config.get<string>("database.sqlitePath", "./artifacts/gateway.sqlite"));
    mkdirSync(dirname(sqlitePath), { recursive: true });
    this.db = new DatabaseSync(sqlitePath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA foreign_keys = ON");
    this.migrate();
  }

  onModuleDestroy(): void {
    this.db?.close();
  }

  connection(): DatabaseSync {
    if (!this.db) throw new Error("SQLite database is not initialized.");
    return this.db;
  }

  private migrate(): void {
    const db = this.connection();
    db.exec(`
      CREATE TABLE IF NOT EXISTS credentials (
        tenant_id TEXT NOT NULL,
        provider TEXT NOT NULL,
        key_name TEXT NOT NULL,
        envelope_json TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (tenant_id, provider, key_name)
      );

      CREATE TABLE IF NOT EXISTS audit_events (
        audit_id TEXT PRIMARY KEY,
        event_type TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        tenant_id TEXT NOT NULL,
        target TEXT NOT NULL,
        decision TEXT NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

    `);
  }
}
