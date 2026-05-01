import { randomUUID } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { access, appendFile, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GatewayError } from '../../common/errors';
import { VaultService } from '../../infra/vault/vault.service';
import { BenchmarkDraftService } from './benchmark-draft.service';
import { BenchmarkGatewayStore } from './benchmark-gateway-store.service';
import { BenchmarkSocketHub } from './benchmark-socket-hub.service';
import { BenchCampaignRequestDto } from './dto/bench-campaign-request.dto';
import {
  BenchCampaignCreateResponseDto,
  BenchCampaignStatusResponseDto,
  BenchCampaignSummaryResponseDto
} from './dto/bench-campaign-response.dto';
import { BenchBenchmarkDashboardResponseDto } from './dto/bench-benchmark-dashboard-response.dto';
import { BenchDraftRequestDto } from './dto/bench-draft-request.dto';
import { BenchRunCreateResponseDto } from './dto/bench-run-create-response.dto';
import { BenchRunRequestDto } from './dto/bench-run-request.dto';
import { BenchRunStatusResponseDto } from './dto/bench-run-status-response.dto';
import { BenchRunSummaryResponseDto } from './dto/bench-run-summary-response.dto';
import { normalizeBenchmarkFileMimeType } from './file-mime';

type UploadedBenchmarkFile = {
  originalname: string;
  size: number;
  mimetype: string;
  buffer: Buffer;
};

type StoredInputFile = {
  name: string;
  size: number;
  type: string;
  storage_path: string;
};

const MAX_BENCHMARK_FILE_COUNT = 20;
const MAX_BENCHMARK_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_BENCHMARK_TOTAL_FILE_SIZE_BYTES = 50 * 1024 * 1024;

type RunSnapshot = {
  contact: BenchRunRequestDto['contact'];
  objective: BenchRunRequestDto['objective'];
  providers: Array<{
    provider: 'google' | 'openai' | 'anthropic' | 'xai' | 'deepseek' | 'groq' | 'together' | 'fireworks';
    credential_mode: 'managed' | 'byok';
  }>;
  inputs: {
    mode: 'upload';
    files: StoredInputFile[];
  };
  delivery: BenchRunRequestDto['delivery'];
  metadata?: Record<string, unknown>;
};

interface RunRecord {
  runId: string;
  sessionId: string;
  createdAt: string;
  updatedAt: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  phase: string;
  progress: {
    completedSteps: number;
    totalSteps: number;
    message: string;
  };
  request: RunSnapshot;
  summary: BenchRunSummaryResponseDto | null;
  downloads: Array<{ kind: string; path: string }>;
  errorMessage?: string;
  workDir: string;
  executionMode?: 'bench_service' | 'local_runner';
  benchRunId?: string;
}

interface RunnerOutputEvent {
  kind: 'event' | 'result' | 'error';
  type?: string;
  timestamp?: string;
  message?: string;
  metadata?: Record<string, unknown>;
  output_preview?: {
    content: string;
    provider: string;
    model: string;
  } | null;
  summary?: Record<string, unknown>;
  proof_points?: Array<{ label: string; value: string }>;
  charts?: Array<{ id: string; title: string }>;
  downloads?: Array<{ kind: string; path: string }>;
}

interface ReportingBenchmarkSummary {
  benchmark_id?: string;
  session_id: string;
  output_preview?: {
    content: string;
    provider: string;
    model: string;
  } | null;
  summary: Record<string, unknown>;
  proof_points: Array<{ label: string; value: string }>;
  charts: Array<{ id: string; title: string }>;
  downloads: Array<{ kind: string; url: string }>;
}

interface CampaignRecord {
  campaignId: string;
  benchmarkId: string;
  createdAt: string;
  updatedAt: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  phase: string;
  progress: {
    completedSteps: number;
    totalSteps: number;
    message: string;
  };
  request: BenchCampaignRequestDto;
  summary: BenchCampaignSummaryResponseDto | null;
  downloads: Array<{ kind: string; path: string }>;
  errorMessage?: string;
}

@Injectable()
export class BenchmarkService {
  private readonly runs = new Map<string, RunRecord>();
  private readonly campaigns = new Map<string, CampaignRecord>();

  constructor(
    private readonly config: ConfigService,
    private readonly socketHub: BenchmarkSocketHub,
    private readonly vault: VaultService,
    private readonly draftService: BenchmarkDraftService,
    @Optional() private readonly gatewayStore?: BenchmarkGatewayStore
  ) {}

  async createRun(
    request: BenchRunRequestDto,
    uploadedFiles: UploadedBenchmarkFile[] = [],
    sessionToken?: string
  ): Promise<BenchRunCreateResponseDto> {
    const runId = randomUUID();
    const sessionId = randomUUID();
    const traceId = this.pickString(request.metadata?.trace_id) ?? randomUUID();
    const benchmarkId = this.pickString(request.metadata?.benchmark_id) ?? runId;
    const suiteId = this.pickString(request.metadata?.suite_id) ?? 'default-suite';
    const suiteName = this.pickString(request.metadata?.suite_name) ?? 'website-benchmark';
    const tenantId = this.pickString(request.metadata?.tenant_id) ?? null;
    const createdAt = new Date().toISOString();
    const workDir = resolve(this.getRuntimeDir(), runId);
    const resolvedRequest = await this.resolveProviderCredentials(request);
    const persistedFiles = await this.persistUploadedFiles(workDir, uploadedFiles, resolvedRequest.inputs.files ?? []);
    const executionRequest = this.buildExecutionRequest({
      ...resolvedRequest,
      metadata: {
        ...(resolvedRequest.metadata ?? {}),
        trace_id: traceId,
        benchmark_id: benchmarkId,
        suite_id: suiteId,
        suite_name: suiteName
      }
    }, persistedFiles);
    const record: RunRecord = {
      runId,
      sessionId,
      createdAt,
      updatedAt: createdAt,
      status: 'queued',
      phase: 'queued',
      progress: {
        completedSteps: 0,
        totalSteps: this.config.get<number>('benchRuntime.defaultRepetitions', 3) * 2,
        message: 'Run accepted and queued.'
      },
      request: this.buildSnapshot(executionRequest),
      summary: null,
      downloads: [],
      workDir,
      executionMode: this.getBenchServiceBaseUrl() ? 'bench_service' : 'local_runner'
    };

    this.runs.set(runId, record);
    void this.recordGatewayBenchmark({
      benchmarkId,
      suiteId,
      suiteName,
      traceId,
      requestType: 'single_suite',
      status: 'queued',
      runId,
      tenantId,
      sessionId,
      metadata: {
        source: 'cortex-gateway',
        delivery: request.delivery.mode,
        provider_count: request.providers.length
      }
    });
    void this.recordGatewayLog({
      level: 'info',
      eventType: 'benchmark.admitted',
      message: 'Benchmark request admitted by gateway.',
      traceId,
      benchmarkId,
      suiteId,
      suiteName,
      runId,
      tenantId,
      status: 'queued'
    });
    await this.saveRecord(record);
    if (sessionToken) {
      await this.draftService.markSubmitted({
        sessionToken,
        runId,
        sessionId
      });
    }
    await this.appendEventLog(record, {
      type: 'run.queued',
      timestamp: new Date().toISOString(),
      message: 'Run accepted and queued.'
    });
    await this.emit(runId, {
      type: 'run.queued',
      message: 'Run accepted and queued.'
    });

    if (record.executionMode === 'bench_service') {
      void this.submitBenchServiceRun(record, executionRequest);
    } else {
      void this.executeRun(record, executionRequest);
    }

    return {
      session_id: sessionId,
      run_id: runId,
      status: 'queued',
      status_url: `/v1/bench/runs/${runId}`,
      events_url: `/v1/bench/runs/${runId}/ws`,
      summary_url: null
    };
  }

  async getStatus(runId: string): Promise<BenchRunStatusResponseDto> {
    const record = await this.getRecord(runId);
    if (record.executionMode === 'bench_service') {
      await this.refreshBenchServiceRecord(record);
    }
    return {
      run_id: runId,
      status: record.status,
      phase: record.phase,
      progress: {
        completed_steps: record.progress.completedSteps,
        total_steps: record.progress.totalSteps,
        message: record.progress.message
      },
      summary_ready: record.summary !== null,
      downloads: record.downloads.map((download) => ({
        kind: download.kind,
        url: `/v1/bench/runs/${runId}/downloads/${download.kind}`
      }))
    };
  }

  async createCampaign(request: BenchCampaignRequestDto): Promise<BenchCampaignCreateResponseDto> {
    const benchBaseUrl = this.getBenchServiceBaseUrl();
    if (!benchBaseUrl) {
      throw new GatewayError('target_unavailable', 'cortex-bench campaign service target is not configured.');
    }

    const campaignId = request.campaign_id || randomUUID();
    const benchmarkId = request.benchmark_id || campaignId;
    const traceId = request.trace_id || randomUUID();
    const firstSuite = request.phases[0]?.suites[0];
    const suiteId = firstSuite?.name || firstSuite?.path || 'campaign-suite';
    const suiteName = firstSuite?.name || 'campaign-suite';
    const tenantId = this.pickString(request.metadata?.tenant_id) ?? null;
    const createdAt = new Date().toISOString();
    const executionRequest: BenchCampaignRequestDto = {
      ...request,
      campaign_id: campaignId,
      benchmark_id: benchmarkId,
      trace_id: traceId,
      metadata: {
        ...(request.metadata ?? {}),
        submitted_via: 'cortex-gateway'
      }
    };
    const hydratedRequest = await this.resolveCampaignProviderCredentials(executionRequest);
    const record: CampaignRecord = {
      campaignId,
      benchmarkId,
      createdAt,
      updatedAt: createdAt,
      status: 'queued',
      phase: 'submitting_to_bench_service',
      progress: {
        completedSteps: 0,
        totalSteps: Math.max(request.phases.reduce((count, phase) => count + phase.suites.length, 0), 1),
        message: 'Submitting campaign to cortex-bench service.'
      },
      request: hydratedRequest,
      summary: null,
      downloads: []
    };
    this.campaigns.set(campaignId, record);
    void this.recordGatewayBenchmark({
      benchmarkId,
      campaignId,
      suiteId,
      suiteName,
      traceId,
      requestType: 'campaign',
      status: 'queued',
      tenantId,
      metadata: {
        source: 'cortex-gateway',
        phase_count: request.phases.length,
        suite_count: request.phases.reduce((count, phase) => count + phase.suites.length, 0)
      }
    });
    void this.recordGatewayLog({
      level: 'info',
      eventType: 'benchmark.campaign_admitted',
      message: 'Benchmark campaign admitted by gateway.',
      traceId,
      benchmarkId,
      campaignId,
      suiteId,
      suiteName,
      tenantId,
      status: 'queued'
    });

    try {
      const response = await fetch(`${benchBaseUrl}/v1/bench/campaigns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(hydratedRequest)
      });
      const payload = await this.readJsonResponse(response);
      if (!response.ok) {
        throw new Error(typeof payload.message === 'string' ? payload.message : `Bench service returned HTTP ${response.status}.`);
      }
      record.status = 'queued';
      record.phase = 'bench_campaign_queued';
      record.progress.message = 'Campaign accepted by cortex-bench service.';
      record.updatedAt = new Date().toISOString();
      return {
        campaign_id: typeof payload.campaign_id === 'string' ? payload.campaign_id : campaignId,
        benchmark_id: typeof payload.benchmark_id === 'string' ? payload.benchmark_id : benchmarkId,
        status: 'queued',
        status_url: `/v1/bench/campaigns/${campaignId}`,
        summary_url: `/v1/bench/campaigns/${campaignId}/summary`
      };
    } catch (error) {
      record.status = 'failed';
      record.phase = 'failed';
      record.errorMessage = error instanceof Error ? error.message : 'Bench campaign submission failed.';
      record.progress.message = record.errorMessage;
      record.updatedAt = new Date().toISOString();
      throw new GatewayError('target_failed', record.errorMessage);
    }
  }

  async getCampaignStatus(campaignId: string): Promise<BenchCampaignStatusResponseDto> {
    const record = this.getCampaignRecord(campaignId);
    await this.refreshBenchCampaignRecord(record);
    return {
      campaign_id: record.campaignId,
      benchmark_id: record.benchmarkId,
      status: record.status,
      phase: record.phase,
      progress: {
        completed_steps: record.progress.completedSteps,
        total_steps: record.progress.totalSteps,
        message: record.progress.message
      },
      summary_ready: record.summary !== null,
      downloads: record.downloads.map((download) => ({
        kind: download.kind,
        url: `/v1/bench/campaigns/${record.campaignId}/downloads/${download.kind}`
      }))
    };
  }

  async getCampaignSummary(campaignId: string): Promise<BenchCampaignSummaryResponseDto> {
    const record = this.getCampaignRecord(campaignId);
    await this.refreshBenchCampaignRecord(record);
    if (!record.summary) {
      await this.fetchBenchCampaignSummary(record);
    }
    if (!record.summary) {
      throw new GatewayError('not_ready', 'Benchmark campaign summary is not ready yet.');
    }
    return record.summary;
  }

  async getCampaignDownload(campaignId: string, kind: string): Promise<{ path: string; filename: string }> {
    const record = this.getCampaignRecord(campaignId);
    await this.refreshBenchCampaignRecord(record);
    const download = record.downloads.find((entry) => entry.kind === kind);
    if (!download) {
      throw new GatewayError('not_found', `No campaign download artifact is available for kind ${kind}.`);
    }
    return {
      path: download.path,
      filename: this.getCampaignDownloadFilename(campaignId, kind)
    };
  }

  async getBenchmarkDashboard(
    benchmarkId: string,
    options: { refresh?: boolean } = {},
  ): Promise<BenchBenchmarkDashboardResponseDto> {
    const reportingBaseUrl = this.getReportingBaseUrl();
    if (!reportingBaseUrl) {
      throw new GatewayError('target_unavailable', 'cortex-reporting target is not configured.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const query = options.refresh ? '?refresh=true' : '';
      const response = await fetch(`${reportingBaseUrl}/api/benchmarks/${benchmarkId}/dashboard${query}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal
      });
      const payload = response.ok ? await response.json() as BenchBenchmarkDashboardResponseDto : null;
      if (!response.ok || !payload) {
        throw new GatewayError('target_failed', `Reporting dashboard is not available for benchmark ${benchmarkId}.`);
      }
      return payload;
    } catch (error) {
      if (error instanceof GatewayError) {
        throw error;
      }
      throw new GatewayError(
        'target_failed',
        error instanceof Error ? error.message : `Reporting dashboard fetch failed for benchmark ${benchmarkId}.`
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async getBenchmarkHtmlReport(
    benchmarkId: string,
    options: { refresh?: boolean } = {},
  ): Promise<string> {
    const reportingBaseUrl = this.getReportingBaseUrl();
    if (!reportingBaseUrl) {
      throw new GatewayError('target_unavailable', 'cortex-reporting target is not configured.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const query = options.refresh ? '?refresh=true' : '';
      const response = await fetch(`${reportingBaseUrl}/api/benchmarks/${benchmarkId}/report.html${query}`, {
        method: 'GET',
        headers: { Accept: 'text/html' },
        signal: controller.signal
      });
      if (!response.ok) {
        throw new GatewayError('target_failed', `Reporting HTML report is not available for benchmark ${benchmarkId}.`);
      }
      return await response.text();
    } catch (error) {
      if (error instanceof GatewayError) {
        throw error;
      }
      throw new GatewayError(
        'target_failed',
        error instanceof Error ? error.message : `Reporting HTML report fetch failed for benchmark ${benchmarkId}.`
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async getBenchmarkArtifactBundle(
    benchmarkId: string,
    options: { refresh?: boolean } = {},
  ): Promise<Buffer> {
    const reportingBaseUrl = this.getReportingBaseUrl();
    if (!reportingBaseUrl) {
      throw new GatewayError('target_unavailable', 'cortex-reporting target is not configured.');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const query = options.refresh ? '?refresh=true' : '';
      const response = await fetch(`${reportingBaseUrl}/api/benchmarks/${benchmarkId}/bundle.zip${query}`, {
        method: 'GET',
        headers: { Accept: 'application/zip' },
        signal: controller.signal
      });
      if (!response.ok) {
        throw new GatewayError('target_failed', `Reporting artifact bundle is not available for benchmark ${benchmarkId}.`);
      }
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (error instanceof GatewayError) {
        throw error;
      }
      throw new GatewayError(
        'target_failed',
        error instanceof Error ? error.message : `Reporting artifact bundle fetch failed for benchmark ${benchmarkId}.`
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async getSummary(runId: string): Promise<BenchRunSummaryResponseDto> {
    const record = await this.getRecord(runId);
    if (record.executionMode === 'bench_service') {
      await this.refreshBenchServiceRecord(record);
    }
    if (record.status === 'completed') {
      const reportingSummary = await this.fetchReportingSummary(record);
      if (reportingSummary) {
        return reportingSummary;
      }
    }
    if (!record.summary) {
      throw new GatewayError('not_ready', 'Benchmark run summary is not ready yet.');
    }
    return record.summary;
  }

  private async submitBenchServiceRun(record: RunRecord, executionRequest: BenchRunRequestDto): Promise<void> {
    const benchBaseUrl = this.getBenchServiceBaseUrl();
    if (!benchBaseUrl) {
      await this.executeRun(record, executionRequest);
      return;
    }

    record.phase = 'submitting_to_bench_service';
    record.progress.message = 'Submitting run to cortex-bench service.';
    record.updatedAt = new Date().toISOString();
    await this.saveRecord(record);
    await this.emit(record.runId, {
      type: 'bench.submitting',
      message: 'Submitting run to cortex-bench service.'
    });

    try {
      const response = await fetch(`${benchBaseUrl}/v1/bench/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          run_id: record.runId,
          session_id: record.sessionId,
          repetitions: this.config.get<number>('benchRuntime.defaultRepetitions', 3),
          request: executionRequest
        })
      });
      const payload = await this.readJsonResponse(response);
      if (!response.ok) {
        throw new Error(typeof payload.message === 'string' ? payload.message : `Bench service returned HTTP ${response.status}.`);
      }
      record.benchRunId = typeof payload.run_id === 'string' ? payload.run_id : record.runId;
      record.sessionId = typeof payload.session_id === 'string' ? payload.session_id : record.sessionId;
      record.status = 'queued';
      record.phase = 'bench_service_queued';
      record.progress.message = 'Run accepted by cortex-bench service.';
      record.updatedAt = new Date().toISOString();
      await this.saveRecord(record);
      await this.emit(record.runId, {
        type: 'bench.queued',
        message: 'Run accepted by cortex-bench service.'
      });
    } catch (error) {
      record.status = 'failed';
      record.phase = 'failed';
      record.errorMessage = error instanceof Error ? error.message : 'Bench service submission failed.';
      record.progress.message = record.errorMessage;
      record.updatedAt = new Date().toISOString();
      await this.saveRecord(record);
      await this.emit(record.runId, {
        type: 'run.failed',
        message: record.errorMessage
      });
    }
  }

  private async refreshBenchServiceRecord(record: RunRecord): Promise<void> {
    const benchBaseUrl = this.getBenchServiceBaseUrl();
    const benchRunId = record.benchRunId ?? record.runId;
    if (!benchBaseUrl) return;

      try {
        const previousStatus = record.status;
        const previousPhase = record.phase;
        const previousSessionId = record.sessionId;
        const previousSummaryReady = record.summary !== null;
        const response = await fetch(`${benchBaseUrl}/v1/bench/runs/${benchRunId}`, {
          method: 'GET',
          headers: { Accept: 'application/json' }
      });
      if (!response.ok) return;
      const payload = (await response.json()) as Record<string, unknown>;
      record.status = this.normalizeRunStatus(payload.status, record.status);
      record.phase = typeof payload.phase === 'string' ? payload.phase : record.phase;
      record.updatedAt = typeof payload.updated_at === 'string' ? payload.updated_at : new Date().toISOString();
      if (payload.progress && typeof payload.progress === 'object') {
        const progress = payload.progress as Record<string, unknown>;
        record.progress = {
          completedSteps: typeof progress.completed_steps === 'number' ? progress.completed_steps : record.progress.completedSteps,
          totalSteps: typeof progress.total_steps === 'number' ? progress.total_steps : record.progress.totalSteps,
          message: typeof progress.message === 'string' ? progress.message : record.progress.message
        };
      }
      if (typeof payload.session_id === 'string' && payload.session_id.trim().length > 0) {
        record.sessionId = payload.session_id;
      }
      if (Array.isArray(payload.downloads)) {
        record.downloads = payload.downloads.filter((entry): entry is { kind: string; path: string } => {
          return Boolean(entry)
            && typeof (entry as Record<string, unknown>).kind === 'string'
            && typeof (entry as Record<string, unknown>).path === 'string';
        });
      }
      if (payload.summary && typeof payload.summary === 'object') {
        record.summary = this.coerceBenchSummary(record, payload.summary as Record<string, unknown>);
        record.sessionId = record.summary.session_id;
      } else if (record.status === 'completed' && !record.summary) {
        await this.fetchBenchServiceSummary(record, benchBaseUrl, benchRunId);
      }
        if (typeof payload.error_message === 'string') {
          record.errorMessage = payload.error_message;
        }
        await this.syncGatewayBenchmarkState(record, {
          status: previousStatus,
          phase: previousPhase,
          sessionId: previousSessionId,
          summaryReady: previousSummaryReady
        });
        await this.emitLifecycleTransition(previousStatus, record);
        await this.saveRecord(record);
      } catch {
      // Gateway keeps last known state if cortex-bench is briefly unavailable.
    }
  }

  private getCampaignRecord(campaignId: string): CampaignRecord {
    const record = this.campaigns.get(campaignId);
    if (!record) {
      throw new GatewayError('not_found', `Unknown benchmark campaign ${campaignId}.`);
    }
    return record;
  }

  private async refreshBenchCampaignRecord(record: CampaignRecord): Promise<void> {
    const benchBaseUrl = this.getBenchServiceBaseUrl();
    if (!benchBaseUrl) return;

    try {
      const response = await fetch(`${benchBaseUrl}/v1/bench/campaigns/${record.campaignId}`, {
        method: 'GET',
        headers: { Accept: 'application/json' }
      });
      if (!response.ok) return;
      const payload = (await response.json()) as Record<string, unknown>;
      record.status = this.normalizeRunStatus(payload.status, record.status);
      record.phase = typeof payload.phase === 'string' ? payload.phase : record.phase;
      record.updatedAt = typeof payload.updated_at === 'string' ? payload.updated_at : new Date().toISOString();
      if (payload.progress && typeof payload.progress === 'object') {
        const progress = payload.progress as Record<string, unknown>;
        record.progress = {
          completedSteps: typeof progress.completed_steps === 'number' ? progress.completed_steps : record.progress.completedSteps,
          totalSteps: typeof progress.total_steps === 'number' ? progress.total_steps : record.progress.totalSteps,
          message: typeof progress.message === 'string' ? progress.message : record.progress.message
        };
      }
      if (Array.isArray(payload.downloads)) {
        record.downloads = payload.downloads.filter((entry): entry is { kind: string; path: string } => {
          return Boolean(entry)
            && typeof (entry as Record<string, unknown>).kind === 'string'
            && typeof (entry as Record<string, unknown>).path === 'string';
        });
      }
      if (payload.summary && typeof payload.summary === 'object') {
        record.summary = this.coerceBenchCampaignSummary(record, payload.summary as Record<string, unknown>);
      } else if (record.status === 'completed' && !record.summary) {
        await this.fetchBenchCampaignSummary(record);
      }
      if (typeof payload.error_message === 'string') {
        record.errorMessage = payload.error_message;
      }
    } catch {
      // Gateway keeps last known campaign state if cortex-bench is briefly unavailable.
    }
  }

  private async fetchBenchCampaignSummary(record: CampaignRecord): Promise<void> {
    const benchBaseUrl = this.getBenchServiceBaseUrl();
    if (!benchBaseUrl) return;
    const response = await fetch(`${benchBaseUrl}/v1/bench/campaigns/${record.campaignId}/summary`, {
      method: 'GET',
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) return;
    const payload = (await response.json()) as Record<string, unknown>;
    record.summary = this.coerceBenchCampaignSummary(record, payload);
    const artifacts = Array.isArray(payload.artifacts) ? payload.artifacts : [];
    record.downloads = artifacts.filter((entry): entry is { kind: string; path: string } => {
      return Boolean(entry)
        && typeof (entry as Record<string, unknown>).kind === 'string'
        && typeof (entry as Record<string, unknown>).path === 'string';
    });
  }

  private coerceBenchCampaignSummary(record: CampaignRecord, payload: Record<string, unknown>): BenchCampaignSummaryResponseDto {
    return {
      campaign_id: typeof payload.campaign_id === 'string' ? payload.campaign_id : record.campaignId,
      benchmark_id: typeof payload.benchmark_id === 'string' ? payload.benchmark_id : record.benchmarkId,
      trace_id: typeof payload.trace_id === 'string' ? payload.trace_id : null,
      status: this.normalizeRunStatus(payload.status, record.status),
      phases: Array.isArray(payload.phases) ? payload.phases : [],
      artifacts: Array.isArray(payload.artifacts) ? payload.artifacts : [],
      downloads: Array.isArray(payload.downloads)
        ? payload.downloads as Array<{ kind: string; url: string }>
        : record.downloads.map((download) => ({
          kind: download.kind,
          url: `/v1/bench/campaigns/${record.campaignId}/downloads/${download.kind}`
        })),
      metadata: this.isRecord(payload.metadata) ? payload.metadata : {}
    };
  }

  private async fetchBenchServiceSummary(record: RunRecord, benchBaseUrl: string, benchRunId: string): Promise<void> {
    const previousStatus = record.status;
    const previousPhase = record.phase;
    const previousSessionId = record.sessionId;
    const previousSummaryReady = record.summary !== null;
    const response = await fetch(`${benchBaseUrl}/v1/bench/runs/${benchRunId}/summary`, {
      method: 'GET',
      headers: { Accept: 'application/json' }
    });
    if (!response.ok) return;
    const payload = (await response.json()) as Record<string, unknown>;
    record.summary = this.coerceBenchSummary(record, payload);
    record.sessionId = record.summary.session_id;
    await this.syncGatewayBenchmarkState(record, {
      status: previousStatus,
      phase: previousPhase,
      sessionId: previousSessionId,
      summaryReady: previousSummaryReady
    });
  }

  private coerceBenchSummary(record: RunRecord, payload: Record<string, unknown>): BenchRunSummaryResponseDto {
    const benchmarkId = this.pickString(payload.benchmark_id) ?? this.pickString(record.request.metadata?.benchmark_id) ?? record.runId;
    return {
      run_id: record.runId,
      benchmark_id: benchmarkId,
      session_id: typeof payload.session_id === 'string' ? payload.session_id : record.sessionId,
      output_preview: this.isOutputPreview(payload.output_preview) ? payload.output_preview : null,
      summary: this.isRecord(payload.summary) ? payload.summary : {},
      proof_points: Array.isArray(payload.proof_points) ? payload.proof_points as Array<{ label: string; value: string }> : [],
      charts: Array.isArray(payload.charts) ? payload.charts as Array<{ id: string; title: string }> : [],
      downloads: Array.isArray(payload.downloads)
        ? payload.downloads as Array<{ kind: string; url: string }>
        : record.downloads.map((download) => ({ kind: download.kind, url: `/v1/bench/runs/${record.runId}/downloads/${download.kind}` }))
    };
  }

  async getDownload(runId: string, kind: string): Promise<{ path: string; filename: string }> {
    const record = await this.getRecord(runId);
    const download = record.downloads.find((entry) => entry.kind === kind);
    if (!download) {
      throw new GatewayError('not_found', `No download artifact is available for kind ${kind}.`);
    }
    return {
      path: download.path,
      filename: this.getDownloadFilename(runId, kind)
    };
  }

  async getDraft(sessionToken: string) {
    const draft = await this.draftService.get(sessionToken);
    if (!draft) {
      return null;
    }

    return {
      draft_id: draft.draftId,
      session_token: draft.sessionToken,
      status: draft.status,
      payload: draft.payload,
      run_id: draft.runId,
      session_id: draft.sessionId,
      created_at: draft.createdAt,
      updated_at: draft.updatedAt
    };
  }

  async saveDraft(sessionToken: string, request: BenchDraftRequestDto) {
    const draft = await this.draftService.save({
      sessionToken,
      draftId: request.draft_id,
      payload: request.payload
    });

    return {
      draft_id: draft.draftId,
      session_token: draft.sessionToken,
      status: draft.status,
      payload: draft.payload,
      run_id: draft.runId,
      session_id: draft.sessionId,
      created_at: draft.createdAt,
      updated_at: draft.updatedAt
    };
  }

  async clearDraft(sessionToken: string): Promise<void> {
    await this.draftService.clear(sessionToken);
  }

  private async executeRun(record: RunRecord, executionRequest: BenchRunRequestDto): Promise<void> {
    record.status = 'running';
    record.phase = 'preparing_runtime';
    record.updatedAt = new Date().toISOString();
    await this.saveRecord(record);

    const inputPath = resolve(record.workDir, 'input.json');
    const runtimeConfigPath = resolve(record.workDir, 'runtime-config.yaml');

    try {
      const scriptPath = this.getRunnerScriptPath();
      await access(scriptPath, fsConstants.F_OK);
      await mkdir(record.workDir, { recursive: true });
      const artifactsDir = resolve(record.workDir, 'artifacts');
      const dbPath = resolve(record.workDir, 'bench.sqlite');
      await writeFile(
        inputPath,
        JSON.stringify(
          {
            run_id: record.runId,
            session_id: record.sessionId,
            repetitions: this.config.get<number>('benchRuntime.defaultRepetitions', 3),
            request: executionRequest
          },
          null,
          2
        ),
        'utf-8'
      );

      const childProcess = await import('node:child_process');
      const pythonExecutable = this.config.get<string>('benchRuntime.pythonExecutable', 'python');
      const workDir = this.getBenchWorkDir();
      const child = childProcess.spawn(
        pythonExecutable,
        [scriptPath, '--input', inputPath, '--output-dir', artifactsDir, '--db', dbPath],
        {
          cwd: workDir,
          env: process.env,
          stdio: ['ignore', 'pipe', 'pipe']
        }
      );

      let stdoutBuffer = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdoutBuffer += chunk;
        const lines = stdoutBuffer.split(/\r?\n/);
        stdoutBuffer = lines.pop() ?? '';
        for (const line of lines) {
          void this.handleRunnerLine(record, line);
        }
      });

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        const message = chunk.trim();
        if (!message) return;
        void this.emit(record.runId, {
          type: 'suite.started',
          message
        });
      });

      await new Promise<void>((resolvePromise, rejectPromise) => {
        child.on('error', rejectPromise);
        child.on('close', (code) => {
          if (code === 0) {
            resolvePromise();
            return;
          }
          rejectPromise(new Error(`Benchmark runner exited with code ${code}.`));
        });
      });
    } catch (error) {
      record.status = 'failed';
      record.phase = 'failed';
      record.updatedAt = new Date().toISOString();
      record.errorMessage = error instanceof Error ? error.message : 'Benchmark execution failed.';
      await this.saveRecord(record);
      await this.emit(record.runId, {
        type: 'run.failed',
        message: record.errorMessage
      });
    } finally {
      await this.cleanupSensitiveFiles(inputPath, runtimeConfigPath);
    }
  }

  private async handleRunnerLine(record: RunRecord, line: string): Promise<void> {
    const trimmed = line.trim();
    if (!trimmed) return;

    let parsed: RunnerOutputEvent;
    try {
      parsed = JSON.parse(trimmed) as RunnerOutputEvent;
    } catch {
      await this.emit(record.runId, {
        type: 'suite.started',
        message: trimmed
      });
      return;
    }

    if (parsed.kind === 'event') {
      if (parsed.type === 'variant.completed') {
        record.progress.completedSteps += 1;
      }
      record.phase = typeof parsed.type === 'string' ? parsed.type : record.phase;
      record.progress.message = parsed.message ?? record.progress.message;
      record.updatedAt = new Date().toISOString();
      await this.saveRecord(record);
      await this.emit(record.runId, {
        type: parsed.type ?? 'suite.started',
        message: parsed.message ?? 'Benchmark event received.',
        metadata: parsed.metadata
      });
      return;
    }

    if (parsed.kind === 'result') {
      record.status = 'completed';
      record.phase = 'completed';
      record.updatedAt = new Date().toISOString();
      record.downloads = (parsed.downloads ?? []).filter((entry) => entry.path && entry.kind) as Array<{ kind: string; path: string }>;
      record.summary = {
        run_id: record.runId,
        benchmark_id: this.pickString(record.request.metadata?.benchmark_id) ?? record.runId,
        session_id: record.sessionId,
        output_preview: parsed.output_preview ?? null,
        summary: parsed.summary ?? {},
        proof_points: parsed.proof_points ?? [],
        charts: parsed.charts ?? [],
        downloads: record.downloads.map((download) => ({
          kind: download.kind,
          url: `/v1/bench/runs/${record.runId}/downloads/${download.kind}`
        }))
      };
      await this.saveRecord(record);
      await this.emit(record.runId, {
        type: 'run.completed',
        message: parsed.message ?? 'Benchmark run completed.',
        summary_ready: true,
        downloads: record.summary.downloads
      });
      return;
    }

    if (parsed.kind === 'error') {
      record.status = 'failed';
      record.phase = 'failed';
      record.updatedAt = new Date().toISOString();
      record.errorMessage = parsed.message ?? 'Benchmark execution failed.';
      await this.saveRecord(record);
      await this.emit(record.runId, {
        type: 'run.failed',
        message: record.errorMessage
      });
    }
  }

  private async emit(
    runId: string,
    payload: {
      type: string;
      message: string;
      metadata?: Record<string, unknown>;
      summary_ready?: boolean;
      downloads?: Array<{ kind: string; url: string }>;
    }
  ): Promise<void> {
    const event = {
      type: payload.type,
      timestamp: new Date().toISOString(),
      message: payload.message,
      ...(payload.metadata ? { metadata: payload.metadata } : {}),
      ...(payload.summary_ready !== undefined ? { summary_ready: payload.summary_ready } : {}),
      ...(payload.downloads ? { downloads: payload.downloads } : {})
    };
    this.socketHub.publish(runId, event);
    const record = this.runs.get(runId);
    if (record) {
      await this.appendEventLog(record, event);
    }
  }

  private async emitLifecycleTransition(
    previousStatus: RunRecord['status'],
    record: RunRecord
  ): Promise<void> {
    if (previousStatus !== record.status && record.status === 'completed') {
      await this.emit(record.runId, {
        type: 'run.completed',
        message: 'Benchmark run completed.',
        summary_ready: record.summary !== null,
        downloads: record.summary?.downloads ?? record.downloads.map((download) => ({
          kind: download.kind,
          url: `/v1/bench/runs/${record.runId}/downloads/${download.kind}`
        }))
      });
      return;
    }

    if (previousStatus !== record.status && record.status === 'failed') {
      await this.emit(record.runId, {
        type: 'run.failed',
        message: record.errorMessage ?? 'Benchmark execution failed.'
      });
    }
  }

  private async syncGatewayBenchmarkState(
    record: RunRecord,
    previousState?: {
      status: RunRecord['status'];
      phase: string;
      sessionId: string;
      summaryReady: boolean;
    }
  ): Promise<void> {
    const benchmarkId = this.pickString(record.summary?.benchmark_id)
      ?? this.pickString(record.request.metadata?.benchmark_id)
      ?? record.runId;
    const suiteId = this.pickString(record.request.metadata?.suite_id) ?? 'default-suite';
    const suiteName = this.pickString(record.request.metadata?.suite_name) ?? 'website-benchmark';
    const traceId = this.pickString(record.request.metadata?.trace_id) ?? record.runId;
    const tenantId = this.pickString(record.request.metadata?.tenant_id) ?? null;

    await this.recordGatewayBenchmark({
      benchmarkId,
      suiteId,
      suiteName,
      traceId,
      requestType: 'single_suite',
      status: record.status,
      runId: record.runId,
      tenantId,
      sessionId: record.sessionId,
      metadata: {
        source: 'cortex-gateway',
        execution_mode: record.executionMode ?? null,
        phase: record.phase,
        summary_ready: record.summary !== null
      }
    });

    const shouldLog =
      !previousState
      || previousState.status !== record.status
      || previousState.phase !== record.phase
      || previousState.sessionId !== record.sessionId
      || previousState.summaryReady !== (record.summary !== null);

    if (shouldLog) {
      await this.recordGatewayLog({
        level: record.status === 'failed' ? 'error' : 'info',
        eventType: `benchmark.${record.status}`,
        message:
          record.status === 'completed'
            ? 'Benchmark run completed at gateway.'
            : record.status === 'failed'
              ? (record.errorMessage ?? 'Benchmark run failed at gateway.')
              : 'Benchmark run status updated at gateway.',
        traceId,
        benchmarkId,
        suiteId,
        suiteName,
        runId: record.runId,
        tenantId,
        status: record.status,
        metadata: {
          phase: record.phase,
          session_id: record.sessionId
        }
      });
    }
  }

  private async getRecord(runId: string): Promise<RunRecord> {
    const inMemory = this.runs.get(runId);
    if (inMemory) {
      return inMemory;
    }

    const loaded = await this.loadRecord(runId);
    if (!loaded) {
      throw new GatewayError('not_found', `Unknown benchmark run ${runId}.`);
    }

    if (loaded.status === 'queued' || loaded.status === 'running') {
      loaded.status = 'failed';
      loaded.phase = 'failed';
      loaded.errorMessage = 'Gateway process restarted before benchmark execution completed.';
      loaded.progress.message = loaded.errorMessage;
      loaded.updatedAt = new Date().toISOString();
      await this.saveRecord(loaded);
    }

    this.runs.set(runId, loaded);
    return loaded;
  }

  private async persistUploadedFiles(
    workDir: string,
    uploadedFiles: UploadedBenchmarkFile[],
    fallbackFiles: Array<{ name: string; size: number; type: string; storage_path?: string }>
  ): Promise<StoredInputFile[]> {
    const uploadsDir = resolve(workDir, 'uploads');
    await mkdir(uploadsDir, { recursive: true });

    if (uploadedFiles.length === 0) {
      const normalized = (fallbackFiles ?? []).map((file) => ({
        name: file.name,
        size: file.size,
        type: normalizeBenchmarkFileMimeType(file.name, file.type),
        storage_path: file.storage_path ?? ''
      }));
      this.validateStoredInputFiles(normalized);
      return normalized;
    }

    const stored: StoredInputFile[] = [];
    for (const [index, file] of uploadedFiles.entries()) {
      const safeName = this.sanitizeFileName(file.originalname || `upload-${index + 1}`);
      const destination = resolve(uploadsDir, `${index + 1}-${safeName}`);
      await writeFile(destination, file.buffer);
      stored.push({
        name: file.originalname || safeName,
        size: file.size,
        type: normalizeBenchmarkFileMimeType(file.originalname || safeName, file.mimetype),
        storage_path: destination
      });
    }
    this.validateStoredInputFiles(stored);
    return stored;
  }

  private validateStoredInputFiles(files: StoredInputFile[]): void {
    if (files.length > MAX_BENCHMARK_FILE_COUNT) {
      throw new GatewayError(
        'too_many_files',
        `Benchmark requests support up to ${MAX_BENCHMARK_FILE_COUNT} files per run.`
      );
    }

    const totalSize = files.reduce((sum, file) => sum + Math.max(file.size || 0, 0), 0);
    if (totalSize > MAX_BENCHMARK_TOTAL_FILE_SIZE_BYTES) {
      throw new GatewayError(
        'attachments_too_large',
        `Benchmark attachments exceed the 50 MB total request limit (${totalSize} bytes).`
      );
    }

    const oversized = files.find((file) => file.size > MAX_BENCHMARK_FILE_SIZE_BYTES);
    if (oversized) {
      throw new GatewayError(
        'attachment_too_large',
        `Attachment ${oversized.name} exceeds the 10 MB per-file limit.`
      );
    }
  }

  private buildExecutionRequest(request: BenchRunRequestDto, files: StoredInputFile[]): BenchRunRequestDto {
    return {
      ...request,
      inputs: {
        ...request.inputs,
        files
      }
    };
  }

  private async resolveProviderCredentials(request: BenchRunRequestDto): Promise<BenchRunRequestDto> {
    const providers = [];

    for (const provider of request.providers) {
      const directKey = provider.api_key?.trim();
      const apiKey =
        directKey ||
        (await this.vault.getSharedProviderApiKey(provider.provider)) ||
        this.getEnvProviderApiKey(provider.provider);

      if (!apiKey) {
        throw new GatewayError(
          'credential_not_found',
          `Managed provider key for ${provider.provider} is not configured for benchmark execution.`
        );
      }

      providers.push({
        ...provider,
        api_key: apiKey
      });
    }

    return {
      ...request,
      providers
    };
  }

  private async resolveCampaignProviderCredentials(request: BenchCampaignRequestDto): Promise<BenchCampaignRequestDto> {
    const providers = request.providers ?? [];
    if (providers.length === 0) {
      return request;
    }

    const resolvedProviders = [];
    for (const provider of providers) {
      const directKey = provider.api_key?.trim();
      const apiKey =
        directKey ||
        (await this.vault.getSharedProviderApiKey(provider.provider)) ||
        this.getEnvProviderApiKey(provider.provider);

      if (!apiKey) {
        throw new GatewayError(
          'credential_not_found',
          `Managed provider key for ${provider.provider} is not configured for benchmark execution.`
        );
      }

      resolvedProviders.push({
        ...provider,
        api_key: apiKey
      });
    }

    return {
      ...request,
      providers: resolvedProviders
    };
  }

  private getEnvProviderApiKey(
    provider: 'google' | 'openai' | 'anthropic' | 'xai' | 'deepseek' | 'groq' | 'together' | 'fireworks'
  ): string | null {
    const envNameByProvider = {
      google: 'GOOGLE_API_KEY',
      openai: 'OPENAI_API_KEY',
      anthropic: 'ANTHROPIC_API_KEY',
      xai: 'XAI_API_KEY',
      deepseek: 'DEEPSEEK_API_KEY',
      groq: 'GROQ_API_KEY',
      together: 'TOGETHER_API_KEY',
      fireworks: 'FIREWORKS_API_KEY'
    } satisfies Record<typeof provider, string>;
    const value = process.env[envNameByProvider[provider]];
    return value && value.trim().length > 0 ? value.trim() : null;
  }

  private buildSnapshot(request: BenchRunRequestDto): RunSnapshot {
    return {
      contact: request.contact,
      objective: request.objective,
      providers: request.providers.map((provider) => ({
        provider: provider.provider,
        credential_mode: provider.credential_mode
      })),
      inputs: {
        mode: request.inputs.mode,
        files: (request.inputs.files ?? []).map((file) => ({
          name: file.name,
          size: file.size,
          type: file.type,
          storage_path: file.storage_path ?? ''
        }))
      },
      delivery: request.delivery,
      metadata: request.metadata
    };
  }

  private async saveRecord(record: RunRecord): Promise<void> {
    await mkdir(record.workDir, { recursive: true });
    await writeFile(this.getStatePath(record.runId), JSON.stringify(record, null, 2), 'utf-8');
  }

  private async loadRecord(runId: string): Promise<RunRecord | null> {
    const path = this.getStatePath(runId);
    try {
      const raw = await readFile(path, 'utf-8');
      return JSON.parse(raw) as RunRecord;
    } catch {
      return null;
    }
  }

  private async appendEventLog(record: RunRecord, event: Record<string, unknown>): Promise<void> {
    await mkdir(record.workDir, { recursive: true });
    await appendFile(resolve(record.workDir, 'events.jsonl'), `${JSON.stringify(event)}\n`, 'utf-8');
  }

  private getStatePath(runId: string): string {
    return resolve(this.getRuntimeDir(), runId, 'run-state.json');
  }

  private getRuntimeDir(): string {
    return resolve(
      this.config.get<string>('benchRuntime.runtimeDir') ?? resolve(process.cwd(), 'artifacts', 'website-bench')
    );
  }

  private async fetchReportingSummary(record: RunRecord): Promise<BenchRunSummaryResponseDto | null> {
    const reportingBaseUrl = this.getReportingBaseUrl();
    if (!reportingBaseUrl) {
      return null;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
      const response = await fetch(`${reportingBaseUrl}/api/sessions/${record.sessionId}/summary`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal
      });
      if (!response.ok) {
        return null;
      }
      const summary = (await response.json()) as ReportingBenchmarkSummary;
      const benchmarkId = typeof summary.benchmark_id === 'string'
        ? summary.benchmark_id
        : this.pickString(record.request.metadata?.benchmark_id) ?? record.runId;
      return {
        run_id: record.runId,
        benchmark_id: benchmarkId,
        session_id: summary.session_id || record.sessionId,
        output_preview: summary.output_preview ?? null,
        summary: summary.summary ?? {},
        proof_points: Array.isArray(summary.proof_points) ? summary.proof_points : [],
        charts: Array.isArray(summary.charts) ? summary.charts : [],
        downloads: this.rewriteReportingDownloads(record, summary.downloads ?? [])
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private rewriteReportingDownloads(
    record: RunRecord,
    reportingDownloads: Array<{ kind: string; url: string }>
  ): Array<{ kind: string; url: string }> {
    const localKinds = new Set(record.downloads.map((download) => download.kind));
    const mergedKinds = new Set<string>([
      ...record.downloads.map((download) => download.kind),
      ...reportingDownloads.map((download) => download.kind).filter(Boolean)
    ]);
    return [...mergedKinds].map((kind) => ({
      kind,
      url: localKinds.has(kind)
        ? `/v1/bench/runs/${record.runId}/downloads/${kind}`
        : reportingDownloads.find((download) => download.kind === kind)?.url ?? ''
    })).filter((download) => download.url);
  }

  private async readJsonResponse(response: Response): Promise<Record<string, unknown>> {
    if (typeof response.text !== 'function') {
      const parsed = await response.json() as unknown;
      return this.isRecord(parsed) ? parsed : {};
    }

    const raw = await response.text();
    if (!raw.trim()) {
      return {};
    }

    try {
      const parsed = JSON.parse(raw) as unknown;
      return this.isRecord(parsed) ? parsed : {};
    } catch {
      return {
        message: raw.trim(),
        raw_body: raw
      };
    }
  }

  private getReportingBaseUrl(): string | null {
    const targets = this.config.get<Array<{ name: string; kind: string; url: string; enabled: boolean }>>('targets', []);
    const reportingTarget = targets.find((target) => target.kind === 'reporting' && target.enabled);
    if (!reportingTarget?.url) {
      return null;
    }
    return reportingTarget.url.replace(/\/+$/, '');
  }

  private getBenchServiceBaseUrl(): string | null {
    const targets = this.config.get<Array<{ name: string; kind: string; url: string; enabled: boolean }>>('targets', []);
    const benchTarget = targets.find((target) => target.kind === 'bench' && target.enabled);
    if (!benchTarget?.url) {
      return null;
    }
    return benchTarget.url.replace(/\/+$/, '');
  }

  private normalizeRunStatus(value: unknown, fallback: RunRecord['status']): RunRecord['status'] {
    return value === 'queued' || value === 'running' || value === 'completed' || value === 'failed'
      ? value
      : fallback;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private isOutputPreview(value: unknown): value is { content: string; provider: string; model: string } {
    return this.isRecord(value)
      && typeof value.content === 'string'
      && typeof value.provider === 'string'
      && typeof value.model === 'string';
  }

  private pickString(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
  }

  private async recordGatewayBenchmark(input: {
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
  }): Promise<void> {
    try {
      await this.gatewayStore?.recordBenchmarkRequest(input);
    } catch {
      // Request handling must not fail because local observability storage is unavailable.
    }
  }

  private async recordGatewayLog(input: {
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
  }): Promise<void> {
    try {
      await this.gatewayStore?.recordStructuredLog(input);
    } catch {
      // Request handling must not fail because local observability storage is unavailable.
    }
  }

  private getBenchWorkDir(): string {
    return resolve(
      this.config.get<string>('benchRuntime.workDir') ?? resolve(process.cwd(), '..', '..')
    );
  }

  private getRunnerScriptPath(): string {
    return resolve(
      this.config.get<string>('benchRuntime.runnerScriptPath') ?? resolve(process.cwd(), 'scripts', 'website_bench_runner.py')
    );
  }

  private sanitizeFileName(name: string): string {
    return name.replace(/[^a-zA-Z0-9._-]/g, '_');
  }

  private getDownloadFilename(runId: string, kind: string): string {
    const extensionByKind: Record<string, string> = {
      campaign: 'campaign.yaml',
      json: 'json',
      manifest: 'artifact-manifest.json',
      sqlite: 'sqlite'
    };
    const extension = extensionByKind[kind] ?? kind;
    return `${runId}.${extension}`;
  }

  private getCampaignDownloadFilename(campaignId: string, kind: string): string {
    const extensionByKind: Record<string, string> = {
      bundle: 'artifacts.zip',
      manifest: 'campaign-manifest.json',
      sqlite: 'sqlite'
    };
    const extension = extensionByKind[kind] ?? kind;
    return `${campaignId}.${extension}`;
  }

  private async cleanupSensitiveFiles(...paths: string[]): Promise<void> {
    for (const path of paths) {
      try {
        await unlink(path);
      } catch {
        // Best-effort cleanup only.
      }
    }
  }
}

