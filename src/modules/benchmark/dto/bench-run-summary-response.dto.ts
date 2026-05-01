export interface BenchRunSummaryResponseDto {
  run_id: string;
  benchmark_id: string;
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

