import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { GatewayError } from "../../common/errors";
import { AdmissionController } from "./admission.types";

@Injectable()
export class DefaultAdmissionController implements AdmissionController {
  constructor(private readonly config: ConfigService) {}

  validate(input: Parameters<AdmissionController["validate"]>[0]): void {
    const allowedTargets = this.config.get<string[]>("admission.allowedTargets", ["mcp"]);
    if (!allowedTargets.includes(input.request.target)) {
      throw new GatewayError("target_not_allowed", "Requested target is not allowed.");
    }
    if (input.rawBodySize > this.config.get<number>("admission.maxBodyBytes", 1_048_576)) {
      throw new GatewayError("request_too_large", "Request body exceeds gateway limit.");
    }
    if ((input.request.prompt?.length ?? 0) > this.config.get<number>("admission.maxPromptChars", 32_000)) {
      throw new GatewayError("prompt_too_large", "Prompt exceeds gateway limit.");
    }
  }
}
