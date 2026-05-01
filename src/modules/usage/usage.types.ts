export interface UsageDecision {
  allowed: boolean;
  reason?: string;
}

export interface UsageRecord {
  tenantId: string;
  subjectId: string;
  target: string;
  provider?: string;
  model?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  costUsd?: number;
}

export interface UsageTracker {
  checkTenantQuota(input: { tenantId: string; target: string }): Promise<UsageDecision>;
  record(input: UsageRecord): Promise<void>;
}
