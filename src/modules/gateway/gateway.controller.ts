import { Body, Controller, Headers, HttpException, HttpStatus, Post, Req } from "@nestjs/common";
import { Request } from "express";
import { fail, ok } from "../../common/gateway-envelope";
import { GatewayError } from "../../common/errors";
import { AdmitRequestDto } from "../admission/dto/admit-request.dto";
import { GatewayService } from "./gateway.service";
import { McpGenerateRequestDto } from "./dto/mcp-generate-request.dto";

@Controller()
export class GatewayController {
  constructor(private readonly gateway: GatewayService) {}

  @Post("admit")
  async admit(@Body() body: AdmitRequestDto, @Headers() headers: Record<string, string | string[] | undefined>, @Req() req: Request) {
    try {
      const rawBodySize = Number(req.headers["content-length"] ?? 0);
      return ok(await this.gateway.admit({ request: body, headers, rawBodySize }));
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.BAD_REQUEST);
      }
      throw error;
    }
  }

  @Post("v1/mcp/generate")
  async generate(
    @Body() body: McpGenerateRequestDto,
    @Headers() headers: Record<string, string | string[] | undefined>,
    @Req() req: Request
  ) {
    try {
      const rawBodySize = Number(req.headers["content-length"] ?? 0);
      return ok(await this.gateway.executeMcpGenerate({ request: body, headers, rawBodySize }));
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.BAD_REQUEST);
      }
      throw error;
    }
  }
}
