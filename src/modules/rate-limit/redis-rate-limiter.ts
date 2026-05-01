import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CallerContext } from "../auth/auth.types";
import { RedisService } from "../../infra/redis/redis.service";
import { RateLimitDecision, RateLimiter } from "./rate-limit.types";

@Injectable()
export class RedisRateLimiter implements RateLimiter {
  constructor(
    private readonly config: ConfigService,
    private readonly redis: RedisService
  ) {}

  async evaluate(input: { caller: CallerContext; target: string }): Promise<RateLimitDecision> {
    if (!this.config.get<boolean>("rateLimit.enabled", true)) return { allowed: true };
    if (!this.redis.isEnabled() || !this.redis.isReady()) return { allowed: true };

    const limit =
      this.config.get<number>("rateLimit.requestsPerMinute", 120) + this.config.get<number>("rateLimit.burst", 20);
    const windowMs = 60_000;
    const identity = input.caller.tenantId ?? input.caller.subjectId;
    const key = this.redis.key(["ratelimit", identity, input.target]);
    const snapshot = await this.redis.recordSlidingWindowHit(key, { nowMs: Date.now(), windowMs });
    if (snapshot === null) return { allowed: true };
    if (snapshot.count > limit) {
      const retryAfterSeconds = snapshot.oldestTimestampMs
        ? Math.max(1, Math.ceil((windowMs - (Date.now() - snapshot.oldestTimestampMs)) / 1000))
        : 60;
      return { allowed: false, retryAfterSeconds, reason: "Gateway rate limit exceeded." };
    }
    return { allowed: true };
  }
}
