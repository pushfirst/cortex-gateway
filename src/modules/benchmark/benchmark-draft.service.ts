import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PostgresService } from '../../database/postgres.service';

export interface BenchmarkDraftRecord {
  draftId: string;
  sessionToken: string;
  status: 'draft' | 'submitted';
  payload: Record<string, unknown>;
  runId: string | null;
  sessionId: string | null;
  createdAt: string;
  updatedAt: string;
}

@Injectable()
export class BenchmarkDraftService implements OnModuleInit {
  constructor(
    private readonly config: ConfigService,
    private readonly postgres: PostgresService
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.postgres.isEnabled() && this.postgres.isReady()) {
      const schema = this.getSchemaName();
      await this.postgres.pool().query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
      await this.postgres.pool().query(`
        CREATE TABLE IF NOT EXISTS ${schema}.benchmark_drafts (
          draft_id TEXT PRIMARY KEY,
          session_token TEXT NOT NULL UNIQUE,
          status TEXT NOT NULL DEFAULT 'draft',
          payload JSONB NOT NULL DEFAULT '{}'::jsonb,
          run_id TEXT NULL,
          session_id TEXT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
    }
  }

  async get(sessionToken: string): Promise<BenchmarkDraftRecord | null> {
    if (this.postgres.isEnabled() && this.postgres.isReady()) {
      const schema = this.getSchemaName();
      const result = await this.postgres.pool().query(
        `SELECT draft_id, session_token, status, payload, run_id, session_id, created_at, updated_at
         FROM ${schema}.benchmark_drafts
         WHERE session_token = $1`,
        [sessionToken]
      );

      if (result.rowCount === 0) {
        return null;
      }

      return this.mapRow(result.rows[0]);
    }

    return this.readFileDraft(sessionToken);
  }

  async save(input: {
    sessionToken: string;
    draftId?: string;
    payload: Record<string, unknown>;
  }): Promise<BenchmarkDraftRecord> {
    const now = new Date().toISOString();
    const existing = await this.get(input.sessionToken);
    const draftId = input.draftId ?? existing?.draftId ?? randomUUID();

    if (this.postgres.isEnabled() && this.postgres.isReady()) {
      const schema = this.getSchemaName();
      const result = await this.postgres.pool().query(
        `INSERT INTO ${schema}.benchmark_drafts (
          draft_id,
          session_token,
          status,
          payload,
          run_id,
          session_id,
          created_at,
          updated_at
        )
        VALUES ($1, $2, 'draft', $3::jsonb, $4, $5, $6::timestamptz, $6::timestamptz)
        ON CONFLICT (session_token)
        DO UPDATE SET
          draft_id = EXCLUDED.draft_id,
          status = 'draft',
          payload = EXCLUDED.payload,
          updated_at = EXCLUDED.updated_at
        RETURNING draft_id, session_token, status, payload, run_id, session_id, created_at, updated_at`,
        [draftId, input.sessionToken, JSON.stringify(input.payload), existing?.runId ?? null, existing?.sessionId ?? null, now]
      );

      return this.mapRow(result.rows[0]);
    }

    const record: BenchmarkDraftRecord = {
      draftId,
      sessionToken: input.sessionToken,
      status: 'draft',
      payload: input.payload,
      runId: existing?.runId ?? null,
      sessionId: existing?.sessionId ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now
    };
    await this.writeFileDraft(record);
    return record;
  }

  async markSubmitted(input: {
    sessionToken: string;
    runId: string;
    sessionId: string;
  }): Promise<void> {
    const existing = await this.get(input.sessionToken);
    if (!existing) {
      return;
    }

    if (this.postgres.isEnabled() && this.postgres.isReady()) {
      const schema = this.getSchemaName();
      await this.postgres.pool().query(
        `UPDATE ${schema}.benchmark_drafts
         SET status = 'submitted', run_id = $2, session_id = $3, updated_at = NOW()
         WHERE session_token = $1`,
        [input.sessionToken, input.runId, input.sessionId]
      );
      return;
    }

    await this.writeFileDraft({
      ...existing,
      status: 'submitted',
      runId: input.runId,
      sessionId: input.sessionId,
      updatedAt: new Date().toISOString()
    });
  }

  async clear(sessionToken: string): Promise<void> {
    if (this.postgres.isEnabled() && this.postgres.isReady()) {
      await this.postgres.pool().query(`DELETE FROM ${this.getSchemaName()}.benchmark_drafts WHERE session_token = $1`, [sessionToken]);
      return;
    }

    try {
      await unlink(this.getFilePath(sessionToken));
    } catch {
      // Best-effort cleanup.
    }
  }

  private mapRow(row: Record<string, unknown>): BenchmarkDraftRecord {
    return {
      draftId: String(row.draft_id),
      sessionToken: String(row.session_token),
      status: row.status === 'submitted' ? 'submitted' : 'draft',
      payload: (row.payload as Record<string, unknown>) ?? {},
      runId: row.run_id ? String(row.run_id) : null,
      sessionId: row.session_id ? String(row.session_id) : null,
      createdAt: new Date(String(row.created_at)).toISOString(),
      updatedAt: new Date(String(row.updated_at)).toISOString()
    };
  }

  private getDraftDir(): string {
    return resolve(
      this.config.get<string>('benchRuntime.runtimeDir') ?? resolve(process.cwd(), 'artifacts', 'website-bench'),
      'drafts'
    );
  }

  private getSchemaName(): string {
    const raw = this.config.get<string>('database.postgresSchema', 'public') ?? 'public';
    return raw.replace(/[^a-zA-Z0-9_]/g, '') || 'public';
  }

  private getFilePath(sessionToken: string): string {
    return resolve(this.getDraftDir(), `${sessionToken.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
  }

  private async readFileDraft(sessionToken: string): Promise<BenchmarkDraftRecord | null> {
    try {
      const raw = await readFile(this.getFilePath(sessionToken), 'utf-8');
      return JSON.parse(raw) as BenchmarkDraftRecord;
    } catch {
      return null;
    }
  }

  private async writeFileDraft(record: BenchmarkDraftRecord): Promise<void> {
    await mkdir(this.getDraftDir(), { recursive: true });
    await writeFile(this.getFilePath(record.sessionToken), JSON.stringify(record, null, 2), 'utf-8');
  }
}
