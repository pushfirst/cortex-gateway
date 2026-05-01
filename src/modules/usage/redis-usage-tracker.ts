import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RedisService } from "../../infra/redis/redis.service";
import { UsageDecision, UsageRecord, UsageTracker } from "./usage.types";

@Injectable()
export class RedisUsageTracker implements UsageTracker {
  constructor(
    private readonly config: ConfigService,
    private readonly redis: RedisService
  ) {}

  async checkTenantQuota(input: { tenantId: string; target: string }): Promise<UsageDecision> {
    if (!this.config.get<boolean>("quota.enabled", false)) return { allowed: true };
    if (!this.redis.isEnabled() || !this.redis.isReady()) return { allowed: true };

    const requestLimit = this.config.get<number>("quota.dailyRequestLimit", 0);
    const tokenLimit = this.config.get<number>("quota.dailyTokenLimit", 0);
    const costLimit = this.config.get<number>("quota.dailyCostUsdLimit", 0);
    const [requestCount, tokenCount, costCount] = await Promise.all([
      this.currentValue(this.key(input.tenantId, "requests")),
      this.currentValue(this.key(input.tenantId, "tokens")),
      this.currentValue(this.key(input.tenantId, "cost_usd"))
    ]);

    if (requestLimit > 0 && requestCount >= requestLimit) {
      return { allowed: false, reason: "Tenant daily request quota exceeded." };
    }
    if (tokenLimit > 0 && tokenCount >= tokenLimit) {
      return { allowed: false, reason: "Tenant daily token quota exceeded." };
    }
    if (costLimit > 0 && costCount >= costLimit) {
      return { allowed: false, reason: "Tenant daily cost quota exceeded." };
    }
    return { allowed: true };
  }

  async record(input: UsageRecord): Promise<void> {
    if (!this.config.get<boolean>("quota.enabled", false)) return;
    if (!this.redis.isEnabled() || !this.redis.isReady()) return;

    const ttlSeconds = this.secondsUntilUtcDayEnd();
    await this.redis.incrementBy(this.key(input.tenantId, "requests"), 1, ttlSeconds);
    if ((input.totalTokens ?? 0) > 0) {
      await this.redis.incrementBy(this.key(input.tenantId, "tokens"), input.totalTokens ?? 0, ttlSeconds);
    }
    if ((input.costUsd ?? 0) > 0) {
      await this.redis.incrementBy(this.key(input.tenantId, "cost_usd"), input.costUsd ?? 0, ttlSeconds);
    }
  }

  private async currentValue(key: string): Promise<number> {
    const value = await this.redis.get(key);
    return value ? Number.parseFloat(value) : 0;
  }

  private key(tenantId: string, metric: string): string {
    const day = new Date().toISOString().slice(0, 10);
    return this.redis.key(["quota", tenantId, day, metric]);
  }

  private secondsUntilUtcDayEnd(): number {
    const now = new Date();
    const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0);
    return Math.max(60, Math.ceil((end - now.getTime()) / 1000) + 300);
  }
}
