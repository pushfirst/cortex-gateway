export interface GatewayEnvelope<T> {
  ok: boolean;
  data: T | null;
  error: {
    code: string;
    message: string;
    retry_after_seconds?: number | null;
  } | null;
}

export function ok<T>(data: T): GatewayEnvelope<T> {
  return { ok: true, data, error: null };
}

export function fail(code: string, message: string, retryAfterSeconds?: number): GatewayEnvelope<null> {
  return {
    ok: false,
    data: null,
    error: {
      code,
      message,
      retry_after_seconds: retryAfterSeconds ?? null
    }
  };
}
