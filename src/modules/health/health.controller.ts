import { Controller, Get } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ok } from "../../common/gateway-envelope";
import { PostgresService } from "../../database/postgres.service";
import { RedisService } from "../../infra/redis/redis.service";
import { VaultService } from "../../infra/vault/vault.service";
import { StaticFanoutRouter } from "../fanout/static-fanout.router";

@Controller()
export class HealthController {
  constructor(
    private readonly config: ConfigService,
    private readonly fanout: StaticFanoutRouter,
    private readonly redis: RedisService,
    private readonly postgres: PostgresService,
    private readonly vault: VaultService
  ) {}

  @Get("health")
  async health() {
    return ok({
      status: "ok",
      environment: this.config.get<string>("gateway.environment"),
      database: {
        backend: this.config.get<string>("database.backend", "sqlite"),
        postgresReady: this.postgres.isReady()
      },
      quota: {
        enabled: this.config.get<boolean>("quota.enabled", false)
      },
      targets: this.fanout.list().map((target) => target.name),
      redis: {
        enabled: this.redis.isEnabled(),
        ready: this.redis.isReady()
      },
      vault: {
        enabled: this.vault.isEnabled(),
        ready: await this.vault.isReady()
      }
    });
  }

  @Get("ready")
  async ready() {
    const issues: string[] = [];
    if (this.config.get<string>("auth.mode") === "static_token" && this.config.get<unknown[]>("auth.staticTokens", []).length === 0 && !this.vault.isEnabled()) {
      issues.push("Static-token auth is enabled but no tokens are configured.");
    }
    if (this.fanout.list().length === 0) issues.push("No enabled fan-out targets are configured.");
    if (this.redis.isEnabled() && !this.redis.isReady()) issues.push("Redis is enabled but not ready.");
    if (this.config.get<string>("database.backend", "sqlite") === "postgres" && !this.postgres.isReady()) {
      issues.push("Postgres backend is enabled but not ready.");
    }
    if (this.vault.isEnabled() && !(await this.vault.isReady())) {
      issues.push("Vault is enabled but not ready.");
    }
    return {
      ok: issues.length === 0,
      data: { ready: issues.length === 0, issues },
      error: null
    };
  }
}
