import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { GatewayError } from "../../common/errors";
import { GatewayConfiguration } from "../../config/configuration";
import { FanoutRouter, GatewayTarget } from "./fanout.types";

@Injectable()
export class StaticFanoutRouter implements FanoutRouter {
  private readonly targets: Map<string, GatewayTarget>;

  constructor(config: ConfigService) {
    const targets = config.get<GatewayConfiguration["targets"]>("targets", []);
    this.targets = new Map(targets.filter((target) => target.enabled).map((target) => [target.name, target]));
  }

  resolve(targetName: string): GatewayTarget {
    const target = this.targets.get(targetName);
    if (!target) throw new GatewayError("target_unavailable", "Requested target is unavailable.");
    return target;
  }

  list(): GatewayTarget[] {
    return Array.from(this.targets.values());
  }
}
