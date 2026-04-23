import { IsObject, IsOptional, IsString, MaxLength } from "class-validator";

export class AdmitRequestDto {
  @IsString()
  target!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128_000)
  prompt?: string;

  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsOptional()
  @IsString()
  provider?: string;

  @IsOptional()
  @IsString()
  credentialKeyName?: string;
}
