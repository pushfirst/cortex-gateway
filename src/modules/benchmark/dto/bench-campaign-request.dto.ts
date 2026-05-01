import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateNested
} from 'class-validator';

export class BenchCampaignProviderDto {
  @IsEnum(['google', 'openai', 'anthropic', 'xai', 'deepseek', 'groq', 'together', 'fireworks'])
  provider!: 'google' | 'openai' | 'anthropic' | 'xai' | 'deepseek' | 'groq' | 'together' | 'fireworks';

  @IsEnum(['managed', 'byok'])
  credential_mode!: 'managed' | 'byok';

  @IsOptional()
  @IsString()
  @MinLength(10)
  api_key?: string;
}

export class BenchCampaignSuiteDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsString()
  @MinLength(1)
  path!: string;
}

export class BenchCampaignPhaseDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BenchCampaignSuiteDto)
  suites!: BenchCampaignSuiteDto[];

  @IsOptional()
  @IsBoolean()
  parallel?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(16)
  concurrency?: number;

  @IsOptional()
  @IsString()
  output_subdir?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

export class BenchCampaignRequestDto {
  @IsOptional()
  @IsString()
  campaign_id?: string;

  @IsOptional()
  @IsString()
  benchmark_id?: string;

  @IsString()
  @MinLength(1)
  config_path!: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BenchCampaignProviderDto)
  providers?: BenchCampaignProviderDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BenchCampaignPhaseDto)
  phases!: BenchCampaignPhaseDto[];

  @IsOptional()
  @IsString()
  output_dir?: string;

  @IsOptional()
  @IsString()
  db_path?: string;

  @IsOptional()
  @IsString()
  trace_id?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
