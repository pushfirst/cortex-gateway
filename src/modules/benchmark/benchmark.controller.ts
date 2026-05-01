import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Put,
  Res,
  UploadedFiles,
  UseInterceptors
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Response } from 'express';
import { fail, ok } from '../../common/gateway-envelope';
import { GatewayError } from '../../common/errors';
import { BenchmarkService } from './benchmark.service';
import { BenchDraftRequestDto } from './dto/bench-draft-request.dto';
import { BenchRunRequestDto } from './dto/bench-run-request.dto';
import { normalizeBenchmarkFileMimeType } from './file-mime';

type UploadedBenchmarkFile = {
  originalname: string;
  size: number;
  mimetype: string;
  buffer: Buffer;
};

@Controller('v1/bench/runs')
export class BenchmarkController {
  constructor(private readonly benchmark: BenchmarkService) {}

  @Post()
  @UseInterceptors(FilesInterceptor('files', 20, { limits: { fileSize: 10 * 1024 * 1024 } }))
  async createRun(
    @Body() rawBody: Record<string, unknown>,
    @UploadedFiles() files: UploadedBenchmarkFile[] = [],
    @Headers('x-cortex-benchmark-session') sessionToken?: string
  ) {
    try {
      const payload = this.extractPayload(rawBody);
      const body = plainToInstance(BenchRunRequestDto, payload);
      const errors = await validate(body, {
        whitelist: true,
        forbidNonWhitelisted: true,
        validationError: { target: false }
      });

      if (errors.length > 0) {
        throw new HttpException(
          fail('validation_error', this.formatValidationErrors(errors)),
          HttpStatus.BAD_REQUEST
        );
      }

      const createdRun = await this.benchmark.createRun(body, files, sessionToken);
      return ok(createdRun);
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.BAD_REQUEST);
      }
      if (error instanceof SyntaxError) {
        throw new HttpException(fail('validation_error', 'Benchmark payload is not valid JSON.'), HttpStatus.BAD_REQUEST);
      }
      throw error;
    }
  }

  @Get('/draft')
  async getDraft(@Headers('x-cortex-benchmark-session') sessionToken?: string) {
    if (!sessionToken) {
      throw new HttpException(fail('validation_error', 'Benchmark session header is required.'), HttpStatus.BAD_REQUEST);
    }
    return ok(await this.benchmark.getDraft(sessionToken));
  }

  @Put('/draft')
  async saveDraft(
    @Headers('x-cortex-benchmark-session') sessionToken: string | undefined,
    @Body() body: BenchDraftRequestDto
  ) {
    if (!sessionToken) {
      throw new HttpException(fail('validation_error', 'Benchmark session header is required.'), HttpStatus.BAD_REQUEST);
    }
    return ok(await this.benchmark.saveDraft(sessionToken, body));
  }

  @Delete('/draft')
  async clearDraft(@Headers('x-cortex-benchmark-session') sessionToken?: string) {
    if (!sessionToken) {
      throw new HttpException(fail('validation_error', 'Benchmark session header is required.'), HttpStatus.BAD_REQUEST);
    }
    await this.benchmark.clearDraft(sessionToken);
    return ok({ cleared: true });
  }

  @Get(':runId')
  async getStatus(@Param('runId') runId: string) {
    try {
      return ok(await this.benchmark.getStatus(runId));
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.NOT_FOUND);
      }
      throw error;
    }
  }

  @Get(':runId/summary')
  async getSummary(@Param('runId') runId: string) {
    try {
      return ok(await this.benchmark.getSummary(runId));
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.BAD_REQUEST);
      }
      throw error;
    }
  }

  @Get(':runId/downloads/:kind')
  async download(@Param('runId') runId: string, @Param('kind') kind: string, @Res() res: Response) {
    try {
      const download = await this.benchmark.getDownload(runId, kind);
      return res.download(download.path, download.filename);
    } catch (error) {
      if (error instanceof GatewayError) {
        throw new HttpException(fail(error.code, error.message, error.retryAfterSeconds), HttpStatus.NOT_FOUND);
      }
      throw error;
    }
  }

  private extractPayload(rawBody: Record<string, unknown>): Record<string, unknown> {
    const payload = rawBody.payload;
    const parsed = typeof payload === 'string'
      ? (JSON.parse(payload) as Record<string, unknown>)
      : ({ ...rawBody } as Record<string, unknown>);

    const providers = Array.isArray(parsed.providers) ? parsed.providers : [];
    parsed.providers = providers.map((provider) => {
      if (!provider || typeof provider !== 'object') {
        return provider;
      }

      const providerName = (provider as { provider?: unknown }).provider;
      if (typeof providerName !== 'string') {
        return provider;
      }

      const secretKey = `provider_secret_${providerName}`;
      const secret = rawBody[secretKey];
      return {
        ...provider,
        ...(typeof secret === 'string' && secret.trim().length > 0 ? { api_key: secret } : {})
      };
    });

    const inputs = parsed.inputs;
    if (inputs && typeof inputs === 'object') {
      const files = Array.isArray((inputs as { files?: unknown[] }).files)
        ? (inputs as { files: unknown[] }).files
        : [];
      (inputs as { files: unknown[] }).files = files.map((file) => {
        if (!file || typeof file !== 'object') {
          return file;
        }
        const typedFile = file as { name?: unknown; type?: unknown };
        const fileName = typeof typedFile.name === 'string' ? typedFile.name : '';
        return {
          ...typedFile,
          ...(fileName ? { type: normalizeBenchmarkFileMimeType(fileName, typeof typedFile.type === 'string' ? typedFile.type : null) } : {})
        };
      });
    }

    return parsed;
  }

  private formatValidationErrors(errors: Array<{ constraints?: Record<string, string>; children?: unknown[] }>): string {
    const messages: string[] = [];
    for (const error of errors) {
      if (error.constraints) {
        messages.push(...Object.values(error.constraints));
      }
      if (Array.isArray(error.children) && error.children.length > 0) {
        messages.push(
          this.formatValidationErrors(
            error.children as Array<{ constraints?: Record<string, string>; children?: unknown[] }>
          )
        );
      }
    }
    return messages.filter(Boolean).join('; ') || 'Benchmark payload validation failed.';
  }
}
