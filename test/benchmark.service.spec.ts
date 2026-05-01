import { BenchmarkService } from "../src/modules/benchmark/benchmark.service";
import { BenchmarkGatewayStore } from "../src/modules/benchmark/benchmark-gateway-store.service";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

function benchmarkRequest() {
  return {
    contact: { name: "Ada Lovelace", email: "ada@example.com", organization: "Example Inc" },
    objective: { title: "Compare routing" },
    providers: [
      { provider: "openai", credential_mode: "byok", api_key: "sk-test-openai" }
    ],
    inputs: { mode: "upload", files: [] },
    delivery: { mode: "download_bundle" },
    metadata: { benchmark_intent: { policy: "balanced", compare_against: ["openai"] } }
  } as any;
}

describe("BenchmarkService reporting summary", () => {
  it("prefers reporting-backed completed summaries and keeps gateway download URLs", async () => {
    const service = new BenchmarkService(
      {
        get: (key: string, fallback?: unknown) => {
          if (key === "targets") {
            return [{ name: "reporting", kind: "reporting", url: "http://reporting.local", enabled: true }];
          }
          return fallback;
        }
      } as never,
      { publish: jest.fn() } as never,
      {} as never,
      {} as never
    );
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        benchmark_id: "benchmark-1",
        session_id: "session-1",
        output_preview: null,
        summary: { source: "cortex-storage-and-reporting" },
        proof_points: [{ label: "Status", value: "completed" }],
        charts: [{ id: "variant-comparison", title: "Variant comparison" }],
        downloads: [
          { kind: "json", url: "/api/sessions/session-1/artifacts/json" },
          { kind: "campaign", url: "/api/sessions/session-1/artifacts/campaign" }
        ]
      })
    } as Response);

    try {
      (service as any).runs.set("run-1", {
        runId: "run-1",
        sessionId: "session-1",
        createdAt: "2026-04-27T00:00:00Z",
        updatedAt: "2026-04-27T00:00:00Z",
        status: "completed",
        phase: "completed",
        progress: { completedSteps: 1, totalSteps: 1, message: "done" },
        request: {},
        summary: {
          run_id: "run-1",
          session_id: "session-1",
          summary: { source: "gateway-local" },
          proof_points: [],
          charts: [],
          downloads: []
        },
        downloads: [
          { kind: "json", path: "/tmp/report.json" },
          { kind: "campaign", path: "/tmp/campaign.yaml" }
        ],
        workDir: ".tmp"
      });

      const summary = await service.getSummary("run-1");

      expect(fetchMock).toHaveBeenCalledWith("http://reporting.local/api/sessions/session-1/summary", expect.any(Object));
      expect(summary.benchmark_id).toBe("benchmark-1");
      expect(summary.summary.source).toBe("cortex-storage-and-reporting");
      expect(summary.downloads).toEqual([
        { kind: "json", url: "/v1/bench/runs/run-1/downloads/json" },
        { kind: "campaign", url: "/v1/bench/runs/run-1/downloads/campaign" }
      ]);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("proxies benchmark dashboard requests to cortex-reporting", async () => {
    const service = new BenchmarkService(
      {
        get: (key: string, fallback?: unknown) => {
          if (key === "targets") {
            return [{ name: "reporting", kind: "reporting", url: "http://reporting.local", enabled: true }];
          }
          return fallback;
        }
      } as never,
      { publish: jest.fn() } as never,
      {} as never,
      {} as never
    );
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        benchmark_id: "benchmark-1",
        generated_at: "2026-04-27T00:00:00Z",
        overview: {
          benchmark_id: "benchmark-1",
          suite_count: 1,
          total_runs: 4,
          overall_success_rate: 1,
          total_spend_usd: 0.05,
          mean_latency_ms: 1200
        },
        tabs: {
          overview: 1,
          cost: 1,
          latency: 1,
          quality: 1,
          failure_resilience: 1,
          routing: 1
        },
        headline_findings: [],
        provider_selection_mix: [],
        suite_summaries: [],
        variants: [],
        evidence_sections: {
          overview_cards: [],
          leaders: [],
          cold_warm_profiles: [],
          routing_summary: {
            dominant_provider: "openai",
            dominant_share: 1,
            total_runs: 4,
            provider_count: 1
          },
          cost_profile: {
            total_spend_usd: 0.05,
            cheapest_variant_name: "v1",
            cheapest_avg_cost_usd: 0.01,
            variants: []
          },
          latency_profile: {
            mean_latency_ms: 1200,
            fastest_variant_name: "v1",
            fastest_avg_latency_ms: 1200,
            variants: []
          },
          quality_profile: {
            highest_quality_variant_name: "v1",
            highest_quality_score: 0.9,
            variants: []
          },
          failure_resilience_profile: {
            most_resilient_variant_name: "v1",
            highest_success_rate: 1,
            variants: []
          }
        },
        artifacts: [],
        raw_evidence: { proof_points: [] }
      })
    } as Response);

    try {
      const dashboard = await service.getBenchmarkDashboard("benchmark-1", { refresh: true });

      expect(fetchMock).toHaveBeenCalledWith(
        "http://reporting.local/api/benchmarks/benchmark-1/dashboard?refresh=true",
        expect.any(Object)
      );
      expect(dashboard.benchmark_id).toBe("benchmark-1");
      expect(dashboard.overview.total_runs).toBe(4);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("proxies benchmark reporting bundle downloads", async () => {
    const service = new BenchmarkService(
      {
        get: (key: string, fallback?: unknown) => {
          if (key === "targets") {
            return [{ name: "reporting", kind: "reporting", url: "http://reporting.local", enabled: true }];
          }
          return fallback;
        }
      } as never,
      { publish: jest.fn() } as never,
      {} as never,
      {} as never
    );
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      arrayBuffer: async () => Uint8Array.from([80, 75, 3, 4]).buffer
    } as Response);

    try {
      const bundle = await service.getBenchmarkArtifactBundle("benchmark-1", { refresh: true });

      expect(fetchMock).toHaveBeenCalledWith(
        "http://reporting.local/api/benchmarks/benchmark-1/bundle.zip?refresh=true",
        expect.any(Object)
      );
      expect(Buffer.isBuffer(bundle)).toBe(true);
      expect(bundle.length).toBe(4);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("submits new runs to cortex-bench service when the bench target is enabled", async () => {
    const runtimeDir = await mkdtemp(join(tmpdir(), "gateway-bench-service-"));
    const service = new BenchmarkService(
      {
        get: (key: string, fallback?: unknown) => {
          if (key === "targets") {
            return [{ name: "bench", kind: "bench", url: "http://bench.local", enabled: true }];
          }
          if (key === "benchRuntime.runtimeDir") return runtimeDir;
          if (key === "benchRuntime.defaultRepetitions") return 1;
          return fallback;
        }
      } as never,
      { publish: jest.fn() } as never,
      { getSharedProviderApiKey: jest.fn() } as never,
      { markSubmitted: jest.fn() } as never
    );
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ run_id: "bench-run-1", session_id: "bench-session-1", status: "queued" })
    } as Response);

    try {
      const created = await service.createRun(benchmarkRequest());
      for (let attempt = 0; attempt < 20 && fetchMock.mock.calls.length === 0; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      expect(created.status).toBe("queued");
      expect(fetchMock).toHaveBeenCalledWith("http://bench.local/v1/bench/runs", expect.objectContaining({
        method: "POST"
      }));
      const [, init] = fetchMock.mock.calls[0];
      const payload = JSON.parse(String(init?.body));
      expect(payload.request.contact.email).toBe("ada@example.com");
      expect(payload.repetitions).toBe(1);
    } finally {
      fetchMock.mockRestore();
      await rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it("normalizes uploaded benchmark file MIME types before handing off to cortex-bench", async () => {
    const runtimeDir = await mkdtemp(join(tmpdir(), "gateway-bench-files-"));
    const service = new BenchmarkService(
      {
        get: (key: string, fallback?: unknown) => {
          if (key === "targets") {
            return [{ name: "bench", kind: "bench", url: "http://bench.local", enabled: true }];
          }
          if (key === "benchRuntime.runtimeDir") return runtimeDir;
          if (key === "benchRuntime.defaultRepetitions") return 1;
          return fallback;
        }
      } as never,
      { publish: jest.fn() } as never,
      { getSharedProviderApiKey: jest.fn() } as never,
      { markSubmitted: jest.fn() } as never
    );
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ run_id: "bench-run-2", session_id: "bench-session-2", status: "queued" })
    } as Response);

    try {
      await service.createRun(benchmarkRequest(), [
        {
          originalname: "bench.sqlite",
          size: 16,
          mimetype: "",
          buffer: Buffer.from("SQLite format 3\x00", "utf-8")
        },
        {
          originalname: "review.json",
          size: 18,
          mimetype: "application/octet-stream",
          buffer: Buffer.from('{"winner":"cortex"}', "utf-8")
        }
      ]);
      for (let attempt = 0; attempt < 20 && fetchMock.mock.calls.length === 0; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      const [, init] = fetchMock.mock.calls[0];
      const payload = JSON.parse(String(init?.body));
      expect(payload.request.inputs.files).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "bench.sqlite", type: "application/vnd.sqlite3" }),
          expect.objectContaining({ name: "review.json", type: "application/json" })
        ])
      );
    } finally {
      fetchMock.mockRestore();
      await rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it("rejects uploads that exceed the benchmark total attachment size limit", async () => {
    const runtimeDir = await mkdtemp(join(tmpdir(), "gateway-bench-total-limit-"));
    const service = new BenchmarkService(
      {
        get: (key: string, fallback?: unknown) => {
          if (key === "targets") {
            return [{ name: "bench", kind: "bench", url: "http://bench.local", enabled: true }];
          }
          if (key === "benchRuntime.runtimeDir") return runtimeDir;
          if (key === "benchRuntime.defaultRepetitions") return 1;
          return fallback;
        }
      } as never,
      { publish: jest.fn() } as never,
      { getSharedProviderApiKey: jest.fn() } as never,
      { markSubmitted: jest.fn() } as never
    );

    try {
      await expect(service.createRun(
        benchmarkRequest(),
        Array.from({ length: 6 }, (_, index) => ({
          originalname: `artifact-${index + 1}.json`,
          size: 9 * 1024 * 1024,
          mimetype: "application/json",
          buffer: Buffer.alloc(9 * 1024 * 1024, String(index))
        }))
      )).rejects.toMatchObject({
        code: "attachments_too_large"
      });
    } finally {
      await rm(runtimeDir, { recursive: true, force: true });
    }
  });

  it("submits campaign-suite requests to cortex-bench campaign API", async () => {
    const service = new BenchmarkService(
      {
        get: (key: string, fallback?: unknown) => {
          if (key === "targets") {
            return [{ name: "bench", kind: "bench", url: "http://bench.local", enabled: true }];
          }
          return fallback;
        }
      } as never,
      { publish: jest.fn() } as never,
      {} as never,
      {} as never
    );
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ campaign_id: "campaign-1", benchmark_id: "benchmark-1", status: "queued" })
    } as Response);

    try {
      const created = await service.createCampaign({
        campaign_id: "campaign-1",
        benchmark_id: "benchmark-1",
        config_path: "config/cortex.yaml",
        db_path: "artifacts/db/ewma.sqlite",
        output_dir: "artifacts/campaign",
        trace_id: "trace-1",
        phases: [
          {
            name: "cold",
            suites: [{ name: "balanced", path: "artifacts/benchmarks/v7/balanced.yaml" }],
            parallel: false,
            concurrency: 1
          }
        ],
        metadata: { tenant_id: "tenant-1" }
      });

      expect(created).toEqual({
        campaign_id: "campaign-1",
        benchmark_id: "benchmark-1",
        status: "queued",
        status_url: "/v1/bench/campaigns/campaign-1",
        summary_url: "/v1/bench/campaigns/campaign-1/summary"
      });
      expect(fetchMock).toHaveBeenCalledWith("http://bench.local/v1/bench/campaigns", expect.objectContaining({
        method: "POST"
      }));
      const [, init] = fetchMock.mock.calls[0];
      const payload = JSON.parse(String(init?.body));
      expect(payload.phases[0].suites[0].name).toBe("balanced");
      expect(payload.metadata.submitted_via).toBe("cortex-gateway");
      expect(payload.trace_id).toBe("trace-1");
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("records gateway-owned benchmark request and structured log on run admission", async () => {
    const store = {
      recordBenchmarkRequest: jest.fn().mockResolvedValue(undefined),
      recordStructuredLog: jest.fn().mockResolvedValue(undefined)
    };
    const service = new BenchmarkService(
      {
        get: (key: string, fallback?: unknown) => {
          if (key === "targets") {
            return [{ name: "bench", kind: "bench", url: "http://bench.local", enabled: true }];
          }
          if (key === "benchRuntime.defaultRepetitions") return 1;
          return fallback;
        }
      } as never,
      { publish: jest.fn() } as never,
      { getSharedProviderApiKey: jest.fn() } as never,
      { markSubmitted: jest.fn() } as never,
      store as unknown as BenchmarkGatewayStore
    );
    const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ run_id: "bench-run-1", session_id: "bench-session-1", status: "queued" })
    } as Response);

    try {
      await service.createRun({
        ...benchmarkRequest(),
        metadata: {
          trace_id: "trace-1",
          benchmark_id: "benchmark-1",
          suite_id: "suite-1",
          suite_name: "single-suite",
          tenant_id: "tenant-1"
        }
      });
      for (let attempt = 0; attempt < 20 && store.recordStructuredLog.mock.calls.length === 0; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }

      expect(store.recordBenchmarkRequest).toHaveBeenCalledWith(expect.objectContaining({
        benchmarkId: "benchmark-1",
        suiteId: "suite-1",
        suiteName: "single-suite",
        traceId: "trace-1",
        requestType: "single_suite",
        status: "queued",
        tenantId: "tenant-1"
      }));
      expect(store.recordStructuredLog).toHaveBeenCalledWith(expect.objectContaining({
        eventType: "benchmark.admitted",
        traceId: "trace-1",
        benchmarkId: "benchmark-1",
        suiteId: "suite-1",
        status: "queued"
      }));
    } finally {
      fetchMock.mockRestore();
    }
  });
});
