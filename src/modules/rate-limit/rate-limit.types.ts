import { CallerContext } from "../auth/auth.types";

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds?: number;
  reason?: string;
}

export interface RateLimiter {
  evaluate(input: { caller: CallerContext; target: string }): Promise<RateLimitDecision>;
}
