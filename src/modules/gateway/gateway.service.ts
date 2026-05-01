import { Inject, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import {
  ADMISSION_CONTROLLER,
  AUDIT_SINK,
  AUTH_PROVIDER,
  CREDENTIAL_REPOSITORY,
  FANOUT_ROUTER,
  RATE_LIMITER,
  TENANT_RESOLVER,
  USAGE_TRACKER
} from "../../common/tokens";
import { VaultService } from "../../infra/vault/vault.service";
import { GatewayError } from "../../common/errors";
import { AuthProvider } from "../auth/auth.types";
import { TenantResolver } from "../tenancy/tenancy.types";
import { RateLimiter } from "../rate-limit/rate-limit.types";
import { AdmissionController } from "../admission/admission.types";
import { AuditSink } from "../audit/audit.types";
import { FanoutRouter } from "../fanout/fanout.types";
import { CredentialRepository } from "../credential-vault/credential.types";
import { UsageTracker } from "../usage/usage.types";
import { AdmitRequestDto } from "../admission/dto/admit-request.dto";
import { AdmitResponseDto } from "./dto/admit-response.dto";
import { McpGenerateRequestDto } from "./dto/mcp-generate-request.dto";
import { McpGenerateResponseDto } from "./dto/mcp-generate-response.dto";

@Injectable()
export class GatewayService {
  constructor(
    @Inject(AUTH_PROVIDER) private readonly authProvider: AuthProvider,
    @Inject(TENANT_RESOLVER) private readonly tenantResolver: TenantResolver,
    @Inject(RATE_LIMITER) private readonly rateLimiter: RateLimiter,
    @Inject(ADMISSION_CONTROLLER) private readonly admissionController: AdmissionController,
    @Inject(AUDIT_SINK) private readonly auditSink: AuditSink,
    @Inject(FANOUT_ROUTER) private readonly fanoutRouter: FanoutRouter,
    @Inject(CREDENTIAL_REPOSITORY) private readonly credentialRepository: CredentialRepository,
    @Inject(USAGE_TRACKER) private readonly usageTracker: UsageTracker,
    private readonly config: ConfigService,
    private readonly vault: VaultService
  ) {}

  async admit(input: {
    request: AdmitRequestDto;
    headers: Record<string, string | string[] | undefined>;
    rawBodySize: number;
  }): Promise<AdmitResponseDto> {
    const caller = await this.authProvider.authenticate({
      headers: input.headers,
      metadata: input.request.metadata
    });
    const tenant = this.tenantResolver.resolve({
      caller,
      requestedTenantId: input.request.tenantId
    });
    this.admissionController.validate({
      request: input.request,
      rawBodySize: input.rawBodySize
    });
    const rateLimit = await this.rateLimiter.evaluate({ caller, target: input.request.target });
    if (!rateLimit.allowed) {
      await this.auditSink.record({
        auditId: randomUUID(),
        eventType: "gateway.admission.rejected",
        subjectId: caller.subjectId,
        tenantId: tenant.tenantId,
        target: input.request.target,
        decision: "rejected",
        metadata: { reason: "rate_limited" }
      });
      throw new GatewayError("rate_limited", rateLimit.reason ?? "Gateway rate limit exceeded.", rateLimit.retryAfterSeconds);
    }

    const quotaDecision = await this.usageTracker.checkTenantQuota({ tenantId: tenant.tenantId, target: input.request.target });
    if (!quotaDecision.allowed) {
      await this.auditSink.record({
        auditId: randomUUID(),
        eventType: "gateway.admission.rejected",
        subjectId: caller.subjectId,
        tenantId: tenant.tenantId,
        target: input.request.target,
        decision: "rejected",
        metadata: { reason: "quota_exceeded" }
      });
      throw new GatewayError("quota_exceeded", quotaDecision.reason ?? "Tenant quota exceeded.");
    }

    const target = this.fanoutRouter.resolve(input.request.target);
    const credentialReference =
      input.request.provider && input.request.credentialKeyName
        ? await this.credentialRepository.findReference({
            tenant,
            provider: input.request.provider,
            keyName: input.request.credentialKeyName
          })
        : null;
    const audit = await this.auditSink.record({
      auditId: randomUUID(),
      eventType: "gateway.admission.allowed",
      subjectId: caller.subjectId,
      tenantId: tenant.tenantId,
      target: target.name,
      decision: "allowed",
      metadata: {
        targetKind: target.kind,
        credentialReferencePresent: credentialReference !== null
      }
    });
    return {
      allowed: true,
      target: target.name,
      targetUrl: target.url,
      subjectId: caller.subjectId,
      tenantId: tenant.tenantId,
      organizationId: caller.organizationId,
      userId: caller.userId,
      auditId: audit.auditId,
      credentialReferencePresent: credentialReference !== null
    };
  }

  async executeMcpGenerate(input: {
    request: McpGenerateRequestDto;
    headers: Record<string, string | string[] | undefined>;
    rawBodySize: number;
  }): Promise<McpGenerateResponseDto> {
    const decision = await this.admit({
      request: {
        target: "mcp",
        prompt: input.request.prompt,
        metadata: input.request.metadata,
        tenantId: input.request.tenantId,
        provider: input.request.provider,
        credentialKeyName: input.request.credentialKeyName
      },
      headers: input.headers,
      rawBodySize: input.rawBodySize
    });
    const target = this.fanoutRouter.resolve("mcp");
    const runUrl = target.runUrl ?? this.config.get<string>("mcp.runUrl");
    if (!runUrl) throw new GatewayError("target_unavailable", "MCP run URL is not configured.");

    const internalToken = (await this.vault.getMcpInternalToken()) ?? this.config.get<string>("mcp.internalToken", "");
    if (!internalToken) {
      throw new GatewayError("target_unavailable", "MCP internal token is not configured.");
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.get<number>("mcp.requestTimeoutMs", 65_000));
    try {
      const response = await fetch(runUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${internalToken}`
        },
        body: JSON.stringify(this.buildMcpRunBody(input.request, decision)),
        signal: controller.signal
      });
      const rawPayload = await response.text();
      const payload = rawPayload ? (JSON.parse(rawPayload) as Record<string, unknown>) : {};
      if (!response.ok) {
        const targetError = this.extractTargetError(payload);
        const statusDetail = targetError?.message ?? `MCP target returned HTTP ${response.status}.`;
        throw new GatewayError("target_failed", statusDetail, targetError?.retryAfterSeconds);
      }
      await this.usageTracker.record({
        tenantId: decision.tenantId,
        subjectId: decision.subjectId,
        target: "mcp",
        provider: input.request.provider,
        model: input.request.model,
        promptTokens: this.pickNumber(payload, [["data", "usage", "prompt_tokens"], ["data", "response", "usage", "prompt_tokens"], ["data", "response", "prompt_tokens"], ["data", "prompt_tokens"]]),
        completionTokens: this.pickNumber(payload, [["data", "usage", "completion_tokens"], ["data", "response", "usage", "completion_tokens"], ["data", "response", "completion_tokens"], ["data", "completion_tokens"]]),
        totalTokens: this.pickNumber(payload, [["data", "usage", "total_tokens"], ["data", "response", "usage", "total_tokens"], ["data", "response", "total_tokens"], ["data", "total_tokens"]]),
        costUsd: this.pickNumber(payload, [["data", "usage", "cost_usd"], ["data", "response", "usage", "cost_usd"], ["data", "cost_usd"]])
      });
      return {
        gateway: {
          auditId: decision.auditId,
          tenantId: decision.tenantId,
          subjectId: decision.subjectId,
          targetUrl: runUrl
        },
        cortex: payload
      };
    } catch (error) {
      if (error instanceof GatewayError) throw error;
      const reason = error instanceof Error && error.name === "AbortError" ? "MCP target timed out." : "MCP target request failed.";
      throw new GatewayError("target_failed", reason);
    } finally {
      clearTimeout(timeout);
    }
  }

  private extractTargetError(payload: Record<string, unknown>): { message: string; retryAfterSeconds?: number } | null {
    const error = payload.error;
    if (typeof error !== "object" || error === null) {
      return null;
    }
    const detail = error as Record<string, unknown>;
    if (typeof detail.message !== "string" || !detail.message.trim()) {
      return null;
    }
    return {
      message: detail.message,
      retryAfterSeconds:
        typeof detail.retry_after_seconds === "number" && Number.isFinite(detail.retry_after_seconds)
          ? detail.retry_after_seconds
          : undefined
    };
  }

  private buildMcpRunBody(request: McpGenerateRequestDto, decision: AdmitResponseDto): Record<string, unknown> {
    const metadata = {
      ...(request.metadata ?? {}),
      gateway_subject_id: decision.subjectId,
      gateway_tenant_id: decision.tenantId,
      gateway_user_id: decision.userId,
      gateway_organization_id: decision.organizationId,
      gateway_audit_id: decision.auditId
    };
    const body: Record<string, unknown> = {
      config_path: request.config_path,
      prompt: request.prompt,
      system_prompt: request.system_prompt,
      provider: request.provider,
      model: request.model,
      strategy: request.strategy,
      max_tokens: request.max_tokens,
      temperature: request.temperature,
      stream: request.stream,
      tags: request.tags,
      metadata,
      credential_mode: request.credential_mode
    };
    if (request.provider && request.credentialKeyName) {
      body.byok = { provider: request.provider, key_name: request.credentialKeyName };
    }
    return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined));
  }

  private pickNumber(payload: Record<string, unknown>, paths: string[][]): number | undefined {
    for (const path of paths) {
      let cursor: unknown = payload;
      for (const part of path) {
        if (typeof cursor !== "object" || cursor === null || !(part in cursor)) {
          cursor = undefined;
          break;
        }
        cursor = (cursor as Record<string, unknown>)[part];
      }
      if (typeof cursor === "number" && Number.isFinite(cursor)) {
        return cursor;
      }
    }
    return undefined;
  }
}

