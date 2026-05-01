import { Controller, Get, HttpException, HttpStatus, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { fail, ok } from '../../common/gateway-envelope';
import { GatewayError } from '../../common/errors';
import { BenchmarkService } from './benchmark.service';

@Controller('v1/bench/benchmarks')
export class BenchmarkDashboardController {
  constructor(private readonly benchmark: BenchmarkService) {}

  @Get(':benchmarkId/dashboard')
  async getDashboard(
    @Param('benchmarkId') benchmarkId: string,
    @Query('refresh') refresh?: string,
  ) {
    try {
      return ok(
        await this.benchmark.getBenchmarkDashboard(benchmarkId, {
          refresh: refresh === '1' || refresh === 'true',
        }),
      );
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(
          fail(error.code, error.message, error.retryAfterSeconds),
          HttpStatus.BAD_REQUEST,
        );
      }
      throw error;
    }
  }

  @Get(':benchmarkId/report.html')
  async getHtmlReport(
    @Param('benchmarkId') benchmarkId: string,
    @Query('refresh') refresh: string | undefined,
    @Res() response: Response,
  ) {
    try {
      const html = await this.benchmark.getBenchmarkHtmlReport(benchmarkId, {
        refresh: refresh === '1' || refresh === 'true',
      });
      return response.type('text/html').send(html);
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(
          fail(error.code, error.message, error.retryAfterSeconds),
          HttpStatus.BAD_REQUEST,
        );
      }
      throw error;
    }
  }

  @Get(':benchmarkId/bundle.zip')
  async getArtifactBundle(
    @Param('benchmarkId') benchmarkId: string,
    @Query('refresh') refresh: string | undefined,
    @Res() response: Response,
  ) {
    try {
      const bundle = await this.benchmark.getBenchmarkArtifactBundle(benchmarkId, {
        refresh: refresh === '1' || refresh === 'true',
      });
      return response
        .type('application/zip')
        .attachment(`${benchmarkId}-reporting-bundle.zip`)
        .send(bundle);
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(
          fail(error.code, error.message, error.retryAfterSeconds),
          HttpStatus.BAD_REQUEST,
        );
      }
      throw error;
    }
  }
}
