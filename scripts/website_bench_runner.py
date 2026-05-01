"""Website-facing benchmark runner for Cortex gateway."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
from pathlib import Path
import re
from typing import Any
from uuid import uuid4

import yaml

from cortex_bench.app import persist_benchmark_report
from cortex_bench.events import KafkaBenchmarkEventSink
from cortex_bench.models import BenchmarkObjective, BenchmarkRequest, BenchmarkVariant
from cortex_bench.persistence import write_campaign_yaml
from cortex_bench.runner import Benchmarker
from cortex_core.execution import ModelSelection
from cortex_core.models.provider_config import ReasoningLevel
from cortex_core.telemetry.storage import SQLiteTelemetryStorage

DEFAULT_MODELS = {
    "google": "gemini-2.5-flash-lite",
    "openai": "gpt-4o-mini",
    "anthropic": "claude-haiku-4-5-20251001",
}

DEFAULT_REASONING = {
    "google": ReasoningLevel.LOW,
    "openai": ReasoningLevel.MEDIUM,
    "anthropic": ReasoningLevel.LOW,
}

POLICY_TO_STRATEGY = {
    "cost_aware": "cheapest",
    "latency_first": "fastest",
    "balanced": "balanced",
}

POLICY_TO_ROUTING_OBJECTIVE = {
    "cost_aware": "minimize_cost",
    "latency_first": "minimize_latency",
    "balanced": "balanced",
}

POLICY_TO_OBJECTIVE = {
    "cost_aware": BenchmarkObjective.COST,
    "latency_first": BenchmarkObjective.LATENCY,
    "balanced": BenchmarkObjective.BALANCED,
}

POLICY_TO_WEIGHTS = {
    "cost_aware": {"cost": 0.75, "latency": 0.15, "quality": 0.10},
    "latency_first": {"cost": 0.15, "latency": 0.75, "quality": 0.10},
    "balanced": {"cost": 0.34, "latency": 0.33, "quality": 0.33},
}

TEXT_MIME_PREFIXES = ("text/",)
TEXT_MIME_EXACT = {
    "application/json",
    "application/ld+json",
    "application/xml",
    "application/yaml",
    "application/x-yaml",
}
TEXT_SUFFIXES = {".txt", ".md", ".json", ".yaml", ".yml", ".csv", ".log", ".xml", ".py", ".ts", ".tsx", ".js", ".jsx"}
SUPPORTED_PROVIDERS = {"google", "openai", "anthropic"}
DEFAULT_TENANT_ID = "local-benchmark"
PROVIDER_CATALOG = {
    "openai": {
        "models": [
            {
                "name": "gpt-4o-mini",
                "reasoning_level": "medium",
                "cost_per_1k_input_tokens": 0.00015,
                "cost_per_1k_output_tokens": 0.0006,
                "context_window": 128000,
                "quality_score": 0.75,
                "avg_latency_ms": 800,
            }
        ]
    },
    "anthropic": {
        "models": [
            {
                "name": "claude-haiku-4-5-20251001",
                "reasoning_level": "low",
                "cost_per_1k_input_tokens": 0.0008,
                "cost_per_1k_output_tokens": 0.004,
                "context_window": 200000,
                "quality_score": 0.73,
                "avg_latency_ms": 900,
            }
        ]
    },
    "google": {
        "models": [
            {
                "name": "gemini-2.5-flash-lite",
                "reasoning_level": "low",
                "cost_per_1k_input_tokens": 0.000075,
                "cost_per_1k_output_tokens": 0.0003,
                "context_window": 1000000,
                "quality_score": 0.68,
                "avg_latency_ms": 600,
            }
        ]
    },
}


def emit(kind: str, **payload: Any) -> None:
    print(json.dumps({"kind": kind, **payload}), flush=True)


def slugify(value: str) -> str:
    normalized = re.sub(r"[^a-z0-9]+", "-", value.strip().lower()).strip("-")
    return normalized or DEFAULT_TENANT_ID


def derive_tenant_id(request_payload: dict[str, Any]) -> str:
    metadata = request_payload.get("metadata") or {}
    existing = metadata.get("tenant_id")
    if isinstance(existing, str) and existing.strip():
        return existing.strip()

    contact = request_payload.get("contact") or {}
    organization = contact.get("organization")
    if isinstance(organization, str) and organization.strip():
        return slugify(organization)

    email = contact.get("email")
    if isinstance(email, str) and "@" in email:
        return slugify(email.split("@", 1)[0])

    return DEFAULT_TENANT_ID


def build_event_sinks() -> tuple[list[Any], list[str]]:
    brokers = os.environ.get("KAFKA_BROKERS", "").strip()
    if not brokers:
        return [], []

    topic = os.environ.get("CORTEX_BENCHMARK_EVENTS_TOPIC", "cortex-bench-events").strip() or "cortex-bench-events"
    client_id = os.environ.get("CORTEX_BENCHMARK_KAFKA_CLIENT_ID", "cortex-website-bench").strip() or "cortex-website-bench"
    return [
        KafkaBenchmarkEventSink(
            bootstrap_servers=brokers,
            topic=topic,
            client_id=client_id,
        )
    ], [brokers]


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="website_bench_runner.py")
    parser.add_argument("--input", required=True)
    parser.add_argument("--output-dir", required=True)
    parser.add_argument("--db", required=True)
    return parser


def normalize_provider_list(raw: Any, fallback: list[str]) -> list[str]:
    if isinstance(raw, str):
        values = [raw]
    elif isinstance(raw, list):
        values = [str(item) for item in raw]
    else:
        values = []

    normalized = []
    for value in values:
        provider = value.strip().lower()
        if provider in SUPPORTED_PROVIDERS and provider not in normalized:
            normalized.append(provider)

    return normalized or fallback


def resolve_fallback_providers(raw_scope: Any, requested_providers: list[str], primary_provider: str) -> list[str]:
    if raw_scope == "all":
        return [provider for provider in requested_providers if provider != primary_provider]

    providers = normalize_provider_list(raw_scope, [])
    return [provider for provider in providers if provider in requested_providers and provider != primary_provider]


def build_runtime_config(
    providers: list[dict[str, Any]],
    policy: str,
    fallback_providers: list[str],
    telemetry_db_path: Path,
    *,
    attachment_lane: bool = False,
) -> dict[str, Any]:
    provider_names = [provider["provider"] for provider in providers]
    weights = dict(POLICY_TO_WEIGHTS.get(policy, POLICY_TO_WEIGHTS["balanced"]))
    if attachment_lane:
        weights["cost"] = 0.0
        remaining = weights["latency"] + weights["quality"]
        if remaining > 0:
            weights["latency"] = round(weights["latency"] / remaining, 6)
            weights["quality"] = round(weights["quality"] / remaining, 6)
    provider_configs = {
        provider_name: {
            "enabled": True,
            "api_key": next(item["api_key"] for item in providers if item["provider"] == provider_name),
            "default_model": DEFAULT_MODELS[provider_name],
            "default_reasoning_level": DEFAULT_REASONING[provider_name].value,
            "timeout": 30,
            "max_retries": 2,
            **PROVIDER_CATALOG[provider_name],
        }
        for provider_name in provider_names
    }

    return {
        "cortex": {"version": "0.1.0"},
        "providers": provider_configs,
        "routing": {
            "name": "website-benchmark",
            "objective": POLICY_TO_ROUTING_OBJECTIVE.get(policy, "balanced"),
            "weights": weights,
            "constraints": {"provider_allowlist": provider_names, "max_latency_ms": 10000},
            "fallback_behavior": "alternate_provider" if fallback_providers else "same_provider_retry",
            "use_telemetry": True,
            "attachment_lane": attachment_lane,
            "cost_optimization_enabled": not attachment_lane,
        },
        "resilience": {
            "retry": {"max_attempts": 2, "wait_min": 1.0, "wait_max": 5.0, "wait_multiplier": 2.0},
            "fallback": {
                "enabled": bool(fallback_providers),
                "provider_order": [provider_names[0], *fallback_providers],
            },
        },
        "telemetry": {
            "enabled": True,
            "storage": "sqlite",
            "log_level": "INFO",
            "db_path": str(telemetry_db_path),
        },
    }


def build_request(spec: dict[str, Any], config_path: Path) -> BenchmarkRequest:
    request = spec["request"]
    metadata = request.get("metadata") or {}
    intent = metadata.get("benchmark_intent") or {}
    tenant_id = derive_tenant_id(request)
    providers = request["providers"]
    requested_provider_names = [provider["provider"] for provider in providers]
    compare_against = normalize_provider_list(intent.get("compare_against"), requested_provider_names)
    primary_provider = compare_against[0]
    fallback_providers = resolve_fallback_providers(intent.get("fallback_scope"), requested_provider_names, primary_provider)
    policy = str(intent.get("policy") or "balanced").strip().lower()
    workload_prompt = str(metadata.get("workload_prompt") or request["objective"]["title"])
    objective_notes = request["objective"].get("notes") or ""
    supporting_context = build_supporting_context(request["inputs"].get("files") or [])
    attachment_lane = bool(request["inputs"].get("files"))
    effective_policy = policy if not (attachment_lane and policy == "cost_aware") else "balanced"
    strategy = POLICY_TO_STRATEGY.get(effective_policy, "balanced")
    strategy_objective = POLICY_TO_OBJECTIVE.get(effective_policy, BenchmarkObjective.BALANCED)
    prompt = workload_prompt if not supporting_context else f"{workload_prompt}\n\nSupporting benchmark inputs:\n{supporting_context}"
    system_prompt = objective_notes or None

    direct_variants = [
        BenchmarkVariant(
            name=f"direct_{provider}_baseline",
            provider=provider,
            model=DEFAULT_MODELS[provider],
            reasoning_level=DEFAULT_REASONING[provider],
            model_selection=ModelSelection.DEFAULT,
            metadata={"description": f"Direct {provider} baseline"},
        )
        for provider in compare_against
    ]

    strategy_variant = BenchmarkVariant(
        name="strategy_hosted",
        strategy=strategy,
        objective=strategy_objective,
        pin_primary_with_fallback=bool(fallback_providers),
        fallback_providers=fallback_providers,
        metadata={
            "description": "Hosted strategy comparison path",
            "policy": policy,
            "compare_against": compare_against,
            "fallback_providers": fallback_providers,
        },
    )

    baseline_name = direct_variants[0].name if direct_variants else "strategy_hosted"

    return BenchmarkRequest(
        config_path=str(config_path),
        prompt=prompt,
        system_prompt=system_prompt,
        repetitions=int(spec.get("repetitions", 3)),
        tags=["website", "hosted-benchmark"],
        metadata={
            "source": "website",
            "contact_email": request["contact"]["email"],
            "organization": request["contact"]["organization"],
            "delivery_mode": request["delivery"]["mode"],
            "tenant_id": tenant_id,
            "service_name": "cortex-gateway-benchmark",
            "application_id": "cortex-web",
            "session_id": str(spec.get("id") or spec.get("created_at") or uuid4()),
            "trace_id": str(spec.get("id") or uuid4()),
            "policy": policy,
            "effective_policy": effective_policy,
            "fallback_scope": intent.get("fallback_scope"),
            "compare_against": compare_against,
            "scoring_lane": "attachment_bearing" if attachment_lane else "text_only",
            "attachment_lane": attachment_lane,
            **metadata,
        },
        variants=[*direct_variants, strategy_variant],
        baseline_variant=baseline_name,
        quality_reference_variant=baseline_name,
    )


def build_supporting_context(files: list[dict[str, Any]]) -> str:
    sections: list[str] = []
    for file in files:
        name = str(file.get("name") or "uploaded-file")
        mime_type = str(file.get("type") or "")
        storage_path = file.get("storage_path")
        summary = f"- {name} ({mime_type or 'unknown'})"
        if not storage_path:
            sections.append(summary)
            continue

        path = Path(str(storage_path))
        if not path.exists():
            sections.append(f"{summary}\n  File was uploaded but is no longer present at runtime.")
            continue

        if not is_text_like(path, mime_type):
            sections.append(f"{summary}\n  Non-text artifact preserved for download bundle; content not inlined into prompt.")
            continue

        content = safe_read_text(path)
        if not content:
            sections.append(f"{summary}\n  Text file was empty.")
            continue

        preview = content[:8000]
        sections.append(f"{summary}\n  {preview}")
    return "\n\n".join(sections)


def is_text_like(path: Path, mime_type: str) -> bool:
    if mime_type.startswith(TEXT_MIME_PREFIXES):
        return True
    if mime_type in TEXT_MIME_EXACT:
        return True
    return path.suffix.lower() in TEXT_SUFFIXES


def safe_read_text(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="ignore").strip()
    except OSError:
        return ""


def build_output_preview(report) -> dict[str, str] | None:
    for run in report.runs:
        if run.variant_name != "strategy_hosted" or not run.success or run.response is None:
            continue
        return {
            "content": run.response.content,
            "provider": run.response.provider,
            "model": run.response.model,
        }
    return None


def build_summary(report) -> dict[str, Any]:
    primary = next((aggregate for aggregate in report.aggregates if aggregate.variant_name == "strategy_hosted"), None)
    if primary is None and report.aggregates:
        primary = report.aggregates[0]
    if primary is None:
        return {"output_preview": None, "summary": {}, "proof_points": [], "charts": []}

    summary_payload = {
        "proof_points_text": report.proof_points,
        "variant_count": len(report.aggregates),
        "run_count": len(report.runs),
    }
    policy = report.request.metadata.get("policy") if isinstance(report.request.metadata, dict) else None
    compare_against = report.request.metadata.get("compare_against") if isinstance(report.request.metadata, dict) else None
    proof_points = [
        {"label": "Policy", "value": str(policy or "balanced")},
        {"label": "Primary Winner", "value": primary.variant_name},
        {
            "label": "Median Latency",
            "value": f"{primary.p50_latency_ms:.2f} ms" if primary.p50_latency_ms is not None else "n/a",
        },
        {
            "label": "Cost Signal",
            "value": f"${primary.average_cost_usd:.6f}" if primary.average_cost_usd is not None else "n/a",
        },
    ]
    charts = []
    if isinstance(compare_against, list):
        charts.append({"id": "direct-comparison", "title": f"Direct comparison · {', '.join(compare_against)}"})
    charts.append({"id": "resilience", "title": "Resilience and fallback behaviour"})

    return {
        "output_preview": build_output_preview(report),
        "summary": summary_payload,
        "proof_points": proof_points,
        "charts": charts,
    }


def build_telemetry_payloads(telemetry_records: list[Any]) -> list[dict[str, Any]]:
    payloads: list[dict[str, Any]] = []
    for record in telemetry_records:
        payloads.append(
            {
                "id": str(uuid4()),
                "event_type": "RequestTelemetryLogged",
                "tenant_id": record.tenant_id or DEFAULT_TENANT_ID,
                "session_id": record.session_id,
                "occurred_at": record.created_at.isoformat(),
                "timestamp": record.created_at.isoformat(),
                "version": 1,
                "data": {
                    "telemetry_id": str(record.id),
                    "request_id": str(record.request_id),
                    "tenant_id": record.tenant_id or DEFAULT_TENANT_ID,
                    "session_id": record.session_id,
                    "trace_id": record.trace_id or str(record.request_id),
                    "service_name": record.service_name or "cortex-gateway-benchmark",
                    "provider": record.provider,
                    "model": record.model,
                    "strategy": record.strategy,
                    "success": record.success,
                    "latency_ms": record.latency_ms,
                    "cost_usd": record.cost_usd or 0,
                    "prompt_tokens": record.prompt_tokens,
                    "completion_tokens": record.completion_tokens,
                    "alert_flags": list(record.alert_flags),
                    "decision_trace": record.decision_trace.model_dump(mode="json") if record.decision_trace is not None else {},
                    "events": [event.model_dump(mode="json") for event in record.events],
                    "attempts": [
                        {
                            "provider": attempt.provider,
                            "model": attempt.model,
                            "attempt_number": attempt.attempt_number,
                            "is_fallback": attempt.is_fallback,
                            "success": attempt.success,
                            "latency_ms": attempt.latency_ms,
                            "error": attempt.error,
                            "failure_category": attempt.failure_category,
                            "alert_flags": list(attempt.alert_flags),
                        }
                        for attempt in record.attempt_details
                    ],
                },
            }
        )
    return payloads


def emit_telemetry_events(telemetry_payloads: list[dict[str, Any]]) -> tuple[int, str | None]:
    brokers = os.environ.get("KAFKA_BROKERS", "").strip()
    if not brokers or not telemetry_payloads:
        return 0, None

    topic = os.environ.get("CORTEX_TELEMETRY_EVENTS_TOPIC", "cortex-mcp-telemetry").strip() or "cortex-mcp-telemetry"
    client_id = os.environ.get("CORTEX_TELEMETRY_KAFKA_CLIENT_ID", "cortex-website-telemetry").strip() or "cortex-website-telemetry"

    try:
        from kafka import KafkaProducer
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError("Kafka telemetry export requires kafka-python.") from exc

    producer = KafkaProducer(
        bootstrap_servers=brokers,
        client_id=client_id,
        key_serializer=lambda value: value if isinstance(value, bytes) else str(value).encode("utf-8"),
        value_serializer=lambda payload: json.dumps(payload).encode("utf-8"),
    )
    try:
        for payload in telemetry_payloads:
            event_key = payload["data"]["request_id"].encode("utf-8")
            producer.send(topic, key=event_key, value=payload).get(timeout=10)
        producer.flush()
    finally:
        producer.close()
    return len(telemetry_payloads), topic


async def main() -> int:
    args = build_parser().parse_args()
    spec_path = Path(args.input).resolve()
    output_dir = Path(args.output_dir).resolve()
    db_path = Path(args.db).resolve()
    work_dir = spec_path.parent
    spec = json.loads(spec_path.read_text(encoding="utf-8"))
    request = spec["request"]
    metadata = request.get("metadata") or {}
    intent = metadata.get("benchmark_intent") or {}

    emit("event", type="suite.started", timestamp=spec.get("created_at") or None, message="Preparing benchmark runtime.")
    emit("event", type="benchmark.generated", timestamp=None, message="Generated a benchmark from your policy intent and workload prompt.")
    emit("event", type="comparison.started", timestamp=None, message="Preparing direct comparison and hosted strategy paths.")

    config_path = work_dir / "runtime-config.yaml"
    telemetry_db_path = output_dir / "telemetry.sqlite"
    policy = str(intent.get("policy") or "balanced").strip().lower()
    compare_against = normalize_provider_list(intent.get("compare_against"), [provider["provider"] for provider in request["providers"]])
    primary_provider = compare_against[0]
    fallback_providers = resolve_fallback_providers(intent.get("fallback_scope"), [provider["provider"] for provider in request["providers"]], primary_provider)
    attachment_lane = bool(request["inputs"].get("files"))
    config_path.write_text(
        yaml.safe_dump(
            build_runtime_config(
                request["providers"],
                policy,
                fallback_providers,
                telemetry_db_path,
                attachment_lane=attachment_lane,
            ),
            sort_keys=False,
        ),
        encoding="utf-8",
    )

    benchmark_request = build_request(spec, config_path)
    campaign_path = write_campaign_yaml(
        benchmark_request,
        artifacts_dir=output_dir,
        suite_name="website-benchmark",
    )
    emit(
        "event",
        type="campaign.generated",
        timestamp=None,
        message="Generated the benchmark campaign YAML.",
        metadata={"campaign_path": str(campaign_path)},
    )

    async def progress(event: dict[str, Any]) -> None:
        emit("event", **event)

    report = await Benchmarker().run(benchmark_request, progress_callback=progress)
    event_sinks: list[Any] = []
    kafka_targets: list[str] = []
    try:
        event_sinks, kafka_targets = build_event_sinks()
    except Exception as exc:
        emit(
            "event",
            type="reporting.warning",
            timestamp=None,
            message=f"Benchmark completed, but reporting event sink initialization failed: {exc}",
        )

    try:
        persist_result = persist_benchmark_report(
            report,
            db_path=str(db_path),
            artifacts_dir=str(output_dir),
            campaign_path=str(campaign_path),
            suite_name="website-benchmark",
            event_sinks=event_sinks or None,
        )
    finally:
        for sink in event_sinks:
            close = getattr(sink, "close", None)
            if callable(close):
                close()

    summary = build_summary(report)
    downloads = []
    if persist_result.json_path:
        downloads.append({"kind": "json", "path": str(Path(persist_result.json_path).resolve())})
    if persist_result.sqlite_path:
        downloads.append({"kind": "sqlite", "path": str(Path(persist_result.sqlite_path).resolve())})
    if persist_result.campaign_path:
        downloads.append({"kind": "campaign", "path": str(Path(persist_result.campaign_path).resolve())})
    if persist_result.artifact_manifest_path:
        downloads.append({"kind": "manifest", "path": str(Path(persist_result.artifact_manifest_path).resolve())})

    if summary["output_preview"]:
        emit("event", type="output.ready", timestamp=None, message="Output is ready for review.")
    if persist_result.campaign_path:
        emit(
            "event",
            type="campaign.persisted",
            timestamp=None,
            message="Persisted the tested benchmark campaign YAML.",
            metadata={
                "campaign_path": str(Path(persist_result.campaign_path).resolve()),
                "manifest_path": (
                    str(Path(persist_result.artifact_manifest_path).resolve())
                    if persist_result.artifact_manifest_path
                    else None
                ),
            },
        )
    if persist_result.event_count > 0:
        emit(
            "event",
            type="reporting.synced",
            timestamp=None,
            message=f"Published {persist_result.event_count} benchmark events to reporting via Kafka ({', '.join(kafka_targets)}).",
            metadata={"event_count": persist_result.event_count},
        )
    if telemetry_db_path.exists():
        telemetry_storage = SQLiteTelemetryStorage(telemetry_db_path)
        try:
            telemetry_count = await telemetry_storage.count()
            telemetry_records = await telemetry_storage.query(limit=max(telemetry_count, 1))
        finally:
            telemetry_storage.close()

        telemetry_payloads = build_telemetry_payloads(telemetry_records)
        try:
            emitted_count, telemetry_topic = emit_telemetry_events(telemetry_payloads)
        except Exception as exc:
            emit(
                "event",
                type="telemetry.warning",
                timestamp=None,
                message=f"Telemetry capture completed, but telemetry export failed: {exc}",
            )
        else:
            if emitted_count > 0:
                emit(
                    "event",
                    type="telemetry.synced",
                    timestamp=None,
                    message=f"Published {emitted_count} telemetry events to {telemetry_topic}.",
                    metadata={"event_count": emitted_count, "topic": telemetry_topic},
                )

    emit(
        "result",
        message="Benchmark run completed.",
        output_preview=summary["output_preview"],
        summary=summary["summary"],
        proof_points=summary["proof_points"],
        charts=summary["charts"],
        downloads=downloads,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
