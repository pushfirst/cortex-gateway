import { IsObject, IsOptional, IsString } from 'class-validator';

export class BenchDraftRequestDto {
  @IsOptional()
  @IsString()
  draft_id?: string;

  @IsObject()
  payload!: Record<string, unknown>;
}
