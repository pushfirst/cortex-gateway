import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

interface VaultStaticTokenRecord {
  staticToken: string;
  subjectId?: string;
  tenantId?: string;
  userId?: string;
  organizationId?: string;
  roles?: string[];
}

@Injectable()
export class VaultService {
  private readonly logger = new Logger(VaultService.name);
  private readonly cache = new Map<string, { expiresAt: number; value: unknown }>();

  constructor(private readonly config: ConfigService) {}

  isEnabled(): boolean {
    return this.config.get<boolean>("vault.enabled", false);
  }

  async isReady(): Promise<boolean> {
    if (!this.isEnabled()) return false;
    if (!this.config.get<string>("vault.addr") || !this.config.get<string>("vault.token")) return false;
    try {
      const response = await this.request("/v1/sys/health", { method: "GET" });
      return response.ok;
    } catch {
      return false;
    }
  }

  async getGatewayStaticTokenRecord(): Promise<VaultStaticTokenRecord | null> {
    const payload = await this.readCached("internal/gateway");
    if (!payload) return null;
    const staticToken = this.pickString(payload, ["static_token", "token"]);
    if (!staticToken) return null;
    return {
      staticToken,
      subjectId: this.pickString(payload, ["subject_id", "subjectId"]) ?? undefined,
      tenantId: this.pickString(payload, ["tenant_id", "tenantId"]) ?? undefined,
      userId: this.pickString(payload, ["user_id", "userId"]) ?? undefined,
      organizationId: this.pickString(payload, ["organization_id", "organizationId"]) ?? undefined,
      roles: this.pickRoles(payload)
    };
  }

  async getMcpInternalToken(): Promise<string | null> {
    const payload = await this.readCached("internal/mcp");
    return this.pickString(payload, ["internal_token", "token"]);
  }

  async getSharedProviderApiKey(provider: string): Promise<string | null> {
    const payload = await this.readCached(`providers/${provider}`);
    return this.pickString(payload, ["api_key", "apiKey"]);
  }

  private async readCached(relativePath: string): Promise<Record<string, unknown> | null> {
    if (!this.isEnabled()) return null;
    const key = `kv:${relativePath}`;
    const now = Date.now();
    const existing = this.cache.get(key);
    if (existing && existing.expiresAt > now) {
      return existing.value as Record<string, unknown> | null;
    }
    const value = await this.readKv(relativePath);
    this.cache.set(key, {
      expiresAt: now + this.config.get<number>("vault.cacheTtlSeconds", 30) * 1000,
      value
    });
    return value;
  }

  private async readKv(relativePath: string): Promise<Record<string, unknown> | null> {
    const mount = this.config.get<string>("vault.kvMount", "kv");
    const prefix = this.config.get<string>("vault.pathPrefix", "cortex");
    const env = this.config.get<string>("vault.environment", "local");
    const response = await this.request(`/v1/${mount}/data/${prefix}/${env}/${relativePath}`, { method: "GET" }, false);
    if (!response.ok) {
      if (response.status !== 404) {
        this.logger.warn(`Vault lookup failed for ${relativePath} with HTTP ${response.status}.`);
      }
      return null;
    }
    const payload = (await response.json()) as { data?: { data?: Record<string, unknown> } };
    return payload.data?.data ?? null;
  }

  private async request(path: string, init: RequestInit, throwOnFailure = true): Promise<Response> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.get<number>("vault.connectTimeoutMs", 3000));
    try {
      const baseUrl = this.config.get<string>("vault.addr");
      const token = this.config.get<string>("vault.token");
      if (!baseUrl || !token) {
        throw new Error("Vault address or token is not configured.");
      }
      const response = await fetch(`${baseUrl}${path}`, {
        ...init,
        headers: {
          "X-Vault-Token": token,
          ...(init.headers ?? {})
        },
        signal: controller.signal
      });
      if (throwOnFailure && !response.ok) {
        throw new Error(`Vault request failed with HTTP ${response.status}.`);
      }
      return response;
    } finally {
      clearTimeout(timeout);
    }
  }

  private pickString(payload: Record<string, unknown> | null, keys: string[]): string | null {
    if (!payload) return null;
    for (const key of keys) {
      const value = payload[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return null;
  }

  private pickRoles(payload: Record<string, unknown> | null): string[] | undefined {
    if (!payload) return undefined;
    const value = payload.roles;
    if (Array.isArray(value)) {
      return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
    }
    if (typeof value === "string" && value.trim()) {
      return value.split(",").map((entry) => entry.trim()).filter(Boolean);
    }
    return undefined;
  }
}
