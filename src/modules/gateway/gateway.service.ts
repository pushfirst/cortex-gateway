import { Inject, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  ADMISSION_CONTROLLER,
  AUDIT_SINK,
  AUTH_PROVIDER,
  CREDENTIAL_REPOSITORY,
  FANOUT_ROUTER,
  RATE_LIMITER,
  TENANT_RESOLVER
} from "../../common/tokens";
import { GatewayError } from "../../common/errors";
import { AuthProvider } from "../auth/auth.types";
import { TenantResolver } from "../tenancy/tenancy.types";
import { RateLimiter } from "../rate-limit/rate-limit.types";
import { AdmissionController } from "../admission/admission.types";
import { AuditSink } from "../audit/audit.types";
import { FanoutRouter } from "../fanout/fanout.types";
import { CredentialRepository } from "../credential-vault/credential.types";
import { AdmitRequestDto } from "../admission/dto/admit-request.dto";
import { AdmitResponseDto } from "./dto/admit-response.dto";

@Injectable()
export class GatewayService {
  constructor(
    @Inject(AUTH_PROVIDER) private readonly authProvider: AuthProvider,
    @Inject(TENANT_RESOLVER) private readonly tenantResolver: TenantResolver,
    @Inject(RATE_LIMITER) private readonly rateLimiter: RateLimiter,
    @Inject(ADMISSION_CONTROLLER) private readonly admissionController: AdmissionController,
    @Inject(AUDIT_SINK) private readonly auditSink: AuditSink,
    @Inject(FANOUT_ROUTER) private readonly fanoutRouter: FanoutRouter,
    @Inject(CREDENTIAL_REPOSITORY) private readonly credentialRepository: CredentialRepository
  ) {}

  admit(input: {
    request: AdmitRequestDto;
    headers: Record<string, string | string[] | undefined>;
    rawBodySize: number;
  }): AdmitResponseDto {
    const caller = this.authProvider.authenticate({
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
    const rateLimit = this.rateLimiter.evaluate({ caller, target: input.request.target });
    if (!rateLimit.allowed) {
      const audit = this.auditSink.record({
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
    const target = this.fanoutRouter.resolve(input.request.target);
    const credentialReference =
      input.request.provider && input.request.credentialKeyName
        ? this.credentialRepository.findReference({
            tenant,
            provider: input.request.provider,
            keyName: input.request.credentialKeyName
          })
        : null;
    const audit = this.auditSink.record({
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
}
