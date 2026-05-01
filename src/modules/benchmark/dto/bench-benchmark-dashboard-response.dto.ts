export interface BenchBenchmarkDashboardResponseDto {
  benchmark_id: string;
  generated_at: string;
  overview: {
    benchmark_id: string;
    suite_count: number;
    total_runs: number;
    overall_success_rate: number;
    total_spend_usd: number;
    mean_latency_ms: number;
  };
  tabs: {
    overview: number;
    cost: number;
    latency: number;
    quality: number;
    failure_resilience: number;
    routing: number;
  };
  headline_findings: Array<{
    label: string;
    value: string;
    tone: 'info' | 'neutral' | 'warning';
  }>;
  provider_selection_mix: Array<{
    provider: string;
    count: number;
    percentage: number;
  }>;
  suite_summaries: Array<{
    session_id: string;
    suite_name: string;
    status: string;
    run_count: number;
    aggregate_count: number;
    benchmark_id: string;
    phase_name: string | null;
    objective: string | null;
  }>;
  variants: Array<{
    variant_name: string;
    total_runs: number;
    success_rate: number;
    avg_cost_usd: number;
    avg_latency_ms: number;
    p50_latency_ms: number;
    p95_latency_ms: number;
    fallback_rate: number;
    avg_quality_score: number;
  }>;
  evidence_sections: {
    overview_cards: Array<{
      label: string;
      value: string;
      caption: string;
    }>;
    leaders: Array<{
      label: string;
      variant_name: string;
      value: string;
    }>;
    cold_warm_profiles: Array<{
      session_id: string;
      suite_name: string;
      cold_latency_ms: number | null;
      warm_latency_ms: number | null;
    }>;
    routing_summary: {
      dominant_provider: string;
      dominant_share: number;
      total_runs: number;
      provider_count: number;
    };
    cost_profile: {
      total_spend_usd: number;
      cheapest_variant_name: string | null;
      cheapest_avg_cost_usd: number | null;
      variants: Array<{
        variant_name: string;
        avg_cost_usd: number;
        success_rate: number;
        total_runs: number;
      }>;
    };
    latency_profile: {
      mean_latency_ms: number;
      fastest_variant_name: string | null;
      fastest_avg_latency_ms: number | null;
      variants: Array<{
        variant_name: string;
        avg_latency_ms: number;
        p50_latency_ms: number;
        p95_latency_ms: number;
      }>;
    };
    quality_profile: {
      highest_quality_variant_name: string | null;
      highest_quality_score: number | null;
      variants: Array<{
        variant_name: string;
        avg_quality_score: number;
        success_rate: number;
        total_runs: number;
      }>;
    };
    failure_resilience_profile: {
      most_resilient_variant_name: string | null;
      highest_success_rate: number | null;
      variants: Array<{
        variant_name: string;
        success_rate: number;
        fallback_rate: number;
        total_runs: number;
      }>;
    };
    campaign_complete: {
      winner_variant_name: string | null;
      winner_summary: string | null;
      outputs: Array<{
        variant_name: string;
        provider: string;
        model: string;
        reasoning_level: string | null;
        suite_name: string;
        phase_name: string | null;
        objective: string | null;
        content_preview: string;
        trace_summary: string | null;
        proof_points: string[];
        success_rate: number;
        avg_cost_usd: number;
        avg_latency_ms: number;
        avg_quality_score: number;
        fallback_rate: number;
        is_winner: boolean;
      }>;
    };
    impact_cards: Array<{
      key: string;
      title: string;
      summary: string;
      tag: string;
      tone: 'info' | 'neutral' | 'warning';
    }>;
    production_projection: {
      cards: Array<{
        key: string;
        label: string;
        value: string;
        caption: string;
        delta: string;
        tone: 'info' | 'neutral' | 'warning';
      }>;
    };
    benchmark_deep_dive: {
      overview_categories: Array<{
        category: string;
        avg_latency_ms: number;
        avg_cost_usd: number;
        run_count: number;
      }>;
      ewma_learning_profiles: Array<{
        suite_name: string;
        variant_name: string;
        cold_session_id: string;
        warm_session_id: string;
        cold_latency_ms: number;
        warm_latency_ms: number;
        cold_cost_usd: number;
        warm_cost_usd: number;
        latency_improvement_pct: number;
        cost_improvement_pct: number;
      }>;
      provider_mix: Array<{
        provider: string;
        count: number;
        percentage: number;
      }>;
      cost_families: Array<{
        family: string;
        avg_cost_usd: number;
        run_count: number;
      }>;
      latency_load_rows: Array<{
        suite_name: string;
        variant_name: string;
        mean_latency_ms: number;
        p50_latency_ms: number;
        p95_latency_ms: number;
        average_cost_usd: number;
        success_rate: number;
      }>;
      latency_round_rows: Array<{
        suite_name: string;
        variant_name: string;
        mean_latency_ms: number;
        p50_latency_ms: number;
        p95_latency_ms: number;
        average_cost_usd: number;
        success_rate: number;
      }>;
      quality_bubbles: Array<{
        suite_name: string;
        variant_name: string;
        latency_ms: number;
        cost_usd: number;
        quality_score: number;
      }>;
      resilience_rows: Array<{
        suite_name: string;
        variant_name: string;
        success_rate: number;
        fallback_rate: number;
        average_attempt_count: number;
        avg_cost_usd: number;
        p95_latency_ms: number;
      }>;
      failure_taxonomy: Array<{
        failure_mode: string;
        count: number;
      }>;
      routing_strategy_rows: Array<{
        strategy: string;
        mean_cost_usd: number;
        mean_latency_ms: number;
        run_count: number;
      }>;
      resilience_penalty_rows: Array<{
        suite_name: string;
        variant_name: string;
        success_rate: number;
        avg_cost_usd: number;
        p50_latency_ms: number;
        p95_latency_ms: number;
        avg_quality_score: number;
      }>;
      provider_mix_shift: Array<{
        quartile: string;
        provider: string;
        count: number;
      }>;
    };
  };
  artifacts: Array<{
    session_id: string;
    suite_name: string;
    kind: string;
    role: string;
    media_type: string;
    path: string;
  }>;
  raw_evidence: {
    proof_points: string[];
    normalized_metadata: {
      campaign_types: string[];
      phase_types: string[];
      suite_kinds: string[];
      strategy_families: string[];
      warm_states: string[];
      failure_profiles: string[];
      load_profiles: string[];
    };
  };
}
