export interface BenchCampaignCreateResponseDto {
  campaign_id: string;
  benchmark_id: string;
  status: 'queued';
  status_url: string;
  summary_url: string | null;
}

export interface BenchCampaignStatusResponseDto {
  campaign_id: string;
  benchmark_id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  phase: string;
  progress: {
    completed_steps: number;
    total_steps: number;
    message: string;
  };
  summary_ready: boolean;
  downloads: Array<{ kind: string; url: string }>;
}

export interface BenchCampaignSummaryResponseDto {
  campaign_id: string;
  benchmark_id: string;
  trace_id?: string | null;
  status: 'queued' | 'running' | 'completed' | 'failed';
  phases: unknown[];
  artifacts: unknown[];
  downloads: Array<{ kind: string; url: string }>;
  metadata?: Record<string, unknown>;
}
