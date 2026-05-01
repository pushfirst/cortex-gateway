export interface BenchRunStatusResponseDto {
  run_id: string;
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
