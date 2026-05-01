import { IsArray, IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsString, MaxLength, Min } from "class-validator";

export class McpGenerateRequestDto {
  @IsString()
  @MaxLength(32_000)
  prompt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(16_000)
  system_prompt?: string;

  @IsOptional()
  @IsString()
  config_path?: string;

  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsString()
  model?: string;

  @IsOptional()
  @IsString()
  strategy?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  max_tokens?: number;

  @IsOptional()
  @IsNumber()
  temperature?: number;

  @IsOptional()
  @IsBoolean()
  stream?: boolean;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[];

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @IsIn(["server_only", "byok_only", "hybrid"])
  credential_mode?: string;

  @IsOptional()
  @IsString()
  credentialKeyName?: string;
}

