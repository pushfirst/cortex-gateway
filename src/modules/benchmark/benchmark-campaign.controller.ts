import { Body, Controller, Get, HttpException, HttpStatus, Param, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { fail, ok } from '../../common/gateway-envelope';
import { GatewayError } from '../../common/errors';
import { BenchmarkService } from './benchmark.service';
import { BenchCampaignRequestDto } from './dto/bench-campaign-request.dto';

@Controller('v1/bench/campaigns')
export class BenchmarkCampaignController {
  constructor(private readonly benchmark: BenchmarkService) {}

  @Post()
  async createCampaign(@Body() body: BenchCampaignRequestDto) {
    try {
      return ok(await this.benchmark.createCampaign(body));
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.BAD_REQUEST);
      }
      throw error;
    }
  }

  @Get(':campaignId')
  async getCampaignStatus(@Param('campaignId') campaignId: string) {
    try {
      return ok(await this.benchmark.getCampaignStatus(campaignId));
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.NOT_FOUND);
      }
      throw error;
    }
  }

  @Get(':campaignId/summary')
  async getCampaignSummary(@Param('campaignId') campaignId: string) {
    try {
      return ok(await this.benchmark.getCampaignSummary(campaignId));
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.BAD_REQUEST);
      }
      throw error;
    }
  }

  @Get(':campaignId/downloads/:kind')
  async downloadCampaign(@Param('campaignId') campaignId: string, @Param('kind') kind: string, @Res() res: Response) {
    try {
      const download = await this.benchmark.getCampaignDownload(campaignId, kind);
      return res.download(download.path, download.filename);
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.NOT_FOUND);
      }
      throw error;
    }
  }
}
