export interface BenchRunCreateResponseDto {
  session_id: string;
  run_id: string;
  status: 'queued';
  status_url: string;
  events_url: string;
  summary_url: string | null;
}
