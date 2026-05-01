import { Injectable } from "@nestjs/common";
import { UsageDecision, UsageTracker } from "./usage.types";

@Injectable()
export class NoopUsageTracker implements UsageTracker {
  async checkTenantQuota(): Promise<UsageDecision> {
    return { allowed: true };
  }

  async record(): Promise<void> {
    return;
  }
}
