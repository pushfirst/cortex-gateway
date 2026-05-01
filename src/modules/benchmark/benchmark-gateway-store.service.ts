import { randomUUID } from 'node:crypto';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, Repository } from 'typeorm';
import { PostgresService } from '../../database/postgres.service';
import { GatewayBenchmarkRequestEntity } from './entities/gateway-benchmark-request.entity';
import { GatewayStructuredLogEntity } from './entities/gateway-structured-log.entity';

export interface GatewayBenchmarkRecordInput {
  benchmarkId: string;
  suiteId: string;
  suiteName: string;
  traceId: string;
  requestType: 'single_suite' | 'campaign';
  status: string;
  campaignId?: string | null;
  runId?: string | null;
  tenantId?: string | null;
  sessionId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface GatewayStructuredLogInput {
  level: 'debug' | 'info' | 'warn' | 'error';
  eventType: string;
  message: string;
  traceId: string;
  benchmarkId?: string | null;
  suiteId?: string | null;
  suiteName?: string | null;
  runId?: string | null;
  tenantId?: string | null;
  campaignId?: string | null;
  status?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class BenchmarkGatewayStore implements OnModuleInit, OnModuleDestroy {
  private dataSource: DataSource | null = null;
  private benchmarkRepository: Repository<GatewayBenchmarkRequestEntity> | null = null;
  private logRepository: Repository<GatewayStructuredLogEntity> | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly postgres: PostgresService
  ) {}

  async onModuleInit(): Promise<void> {
    if (!this.postgres.isEnabled() || !this.postgres.isReady()) {
      return;
    }

    await this.postgres.pool().query('CREATE SCHEMA IF NOT EXISTS gateway');
    this.dataSource = new DataSource({
      type: 'postgres',
      url: this.config.get<string>('database.postgresUrl'),
      schema: 'gateway',
      entities: [GatewayBenchmarkRequestEntity, GatewayStructuredLogEntity],
      synchronize: true,
      logging: false
    });
    await this.dataSource.initialize();
    this.benchmarkRepository = this.dataSource.getRepository(GatewayBenchmarkRequestEntity);
    this.logRepository = this.dataSource.getRepository(GatewayStructuredLogEntity);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.dataSource?.isInitialized) {
      await this.dataSource.destroy();
    }
  }

  async recordBenchmarkRequest(input: GatewayBenchmarkRecordInput): Promise<void> {
    if (!this.benchmarkRepository) {
      return;
    }

    await this.benchmarkRepository.upsert(
      {
        benchmark_id: input.benchmarkId,
        campaign_id: input.campaignId ?? null,
        suite_id: input.suiteId,
        suite_name: input.suiteName,
        run_id: input.runId ?? null,
        trace_id: input.traceId,
        tenant_id: input.tenantId ?? null,
        session_id: input.sessionId ?? null,
        request_type: input.requestType,
        status: input.status,
        metadata: (input.metadata ?? {}) as any
      },
      ['benchmark_id']
    );
  }

  async recordStructuredLog(input: GatewayStructuredLogInput): Promise<void> {
    const timestamp = new Date();
    const payload = {
      timestamp: timestamp.toISOString(),
      level: input.level,
      service: 'cortex-gateway',
      event_type: input.eventType,
      message: input.message,
      trace_id: input.traceId,
      ...(input.benchmarkId ? { benchmark_id: input.benchmarkId } : {}),
      ...(input.suiteId ? { suite_id: input.suiteId } : {}),
      ...(input.suiteName ? { suite_name: input.suiteName } : {}),
      ...(input.runId ? { run_id: input.runId } : {}),
      ...(input.tenantId ? { tenant_id: input.tenantId } : {}),
      ...(input.campaignId ? { campaign_id: input.campaignId } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {})
    };

    if (this.logRepository) {
      await this.logRepository.save({
        log_id: randomUUID(),
        timestamp,
        level: input.level,
        service: 'cortex-gateway',
        event_type: input.eventType,
        message: input.message,
        trace_id: input.traceId,
        benchmark_id: input.benchmarkId ?? null,
        suite_id: input.suiteId ?? null,
        suite_name: input.suiteName ?? null,
        run_id: input.runId ?? null,
        tenant_id: input.tenantId ?? null,
        campaign_id: input.campaignId ?? null,
        status: input.status ?? null,
        metadata: input.metadata ?? {}
      });
    }

    console.log(JSON.stringify(payload));
  }
}
