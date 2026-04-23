export type GatewayErrorCode =
  | "unauthorized"
  | "tenant_required"
  | "target_not_allowed"
  | "target_unavailable"
  | "rate_limited"
  | "request_too_large"
  | "prompt_too_large"
  | "credential_not_found"
  | "secret_context_mismatch";

export class GatewayError extends Error {
  constructor(
    public readonly code: GatewayErrorCode,
    message: string,
    public readonly retryAfterSeconds?: number
  ) {
    super(message);
  }

  toPayload(): { code: GatewayErrorCode; message: string; retry_after_seconds: number | null } {
    return {
      code: this.code,
      message: this.message,
      retry_after_seconds: this.retryAfterSeconds ?? null
    };
  }
}
