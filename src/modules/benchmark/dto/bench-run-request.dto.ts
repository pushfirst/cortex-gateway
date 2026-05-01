import { Type } from 'class-transformer';
import {
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateNested
} from 'class-validator';

export class BenchRunContactDto {
  @IsString()
  @MinLength(2)
  name!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(2)
  organization!: string;
}

export class BenchRunObjectiveDto {
  @IsString()
  @MinLength(3)
  title!: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class BenchRunProviderDto {
  @IsEnum(['google', 'openai', 'anthropic', 'xai', 'deepseek', 'groq', 'together', 'fireworks'])
  provider!: 'google' | 'openai' | 'anthropic' | 'xai' | 'deepseek' | 'groq' | 'together' | 'fireworks';

  @IsEnum(['managed', 'byok'])
  credential_mode!: 'managed' | 'byok';

  @IsOptional()
  @IsString()
  @MinLength(10)
  api_key?: string;
}

export class BenchRunFileDto {
  @IsString()
  name!: string;

  @IsInt()
  @Min(0)
  size!: number;

  @IsString()
  type!: string;

  @IsOptional()
  @IsString()
  storage_path?: string;
}

export class BenchRunInputDto {
  @IsEnum(['upload'])
  mode!: 'upload';

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BenchRunFileDto)
  files: BenchRunFileDto[] = [];
}

export class BenchRunDeliveryDto {
  @IsEnum(['download_bundle', 'email'])
  mode!: 'download_bundle' | 'email';

  @IsOptional()
  @IsEmail()
  email?: string;
}

export class BenchRunRequestDto {
  @ValidateNested()
  @Type(() => BenchRunContactDto)
  contact!: BenchRunContactDto;

  @ValidateNested()
  @Type(() => BenchRunObjectiveDto)
  objective!: BenchRunObjectiveDto;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BenchRunProviderDto)
  providers!: BenchRunProviderDto[];

  @ValidateNested()
  @Type(() => BenchRunInputDto)
  inputs!: BenchRunInputDto;

  @ValidateNested()
  @Type(() => BenchRunDeliveryDto)
  delivery!: BenchRunDeliveryDto;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}
