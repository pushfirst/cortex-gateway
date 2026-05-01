import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RateLimitDecision, RateLimiter } from "./rate-limit.types";
import { CallerContext } from "../auth/auth.types";

@Injectable()
export class InMemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number[]>();

  constructor(private readonly config: ConfigService) {}

  async evaluate(input: { caller: CallerContext; target: string }): Promise<RateLimitDecision> {
    if (!this.config.get<boolean>("rateLimit.enabled", true)) return { allowed: true };
    const now = Date.now();
    const key = `${input.caller.subjectId}:${input.target}`;
    const bucket = (this.buckets.get(key) ?? []).filter((timestamp) => timestamp > now - 60_000);
    const limit =
      this.config.get<number>("rateLimit.requestsPerMinute", 120) + this.config.get<number>("rateLimit.burst", 20);
    if (bucket.length >= limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((60_000 - (now - bucket[0])) / 1000));
      this.buckets.set(key, bucket);
      return { allowed: false, retryAfterSeconds, reason: "Gateway rate limit exceeded." };
    }
    bucket.push(now);
    this.buckets.set(key, bucket);
    return { allowed: true };
  }
}
