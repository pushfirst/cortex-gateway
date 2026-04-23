import { Controller, Get } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ok } from "../../common/gateway-envelope";
import { StaticFanoutRouter } from "../fanout/static-fanout.router";

@Controller()
export class HealthController {
  constructor(
    private readonly config: ConfigService,
    private readonly fanout: StaticFanoutRouter
  ) {}

  @Get("health")
  health() {
    return ok({
      status: "ok",
      environment: this.config.get<string>("gateway.environment"),
      targets: this.fanout.list().map((target) => target.name)
    });
  }

  @Get("ready")
  ready() {
    const issues: string[] = [];
    if (this.config.get<string>("auth.mode") === "static_token" && this.config.get<unknown[]>("auth.staticTokens", []).length === 0) {
      issues.push("Static-token auth is enabled but no tokens are configured.");
    }
    if (this.fanout.list().length === 0) issues.push("No enabled fan-out targets are configured.");
    return {
      ok: issues.length === 0,
      data: { ready: issues.length === 0, issues },
      error: null
    };
  }
}
