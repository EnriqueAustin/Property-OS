import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  IsArray,
  ArrayMaxSize,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CancellationPolicy } from '../entities/rate-plan.entity';

export class CreateRatePlanDto {
  @IsUUID()
  room_type_id: string;

  @IsString()
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  /** Percentage adjustment to the nightly rate, e.g. -15 = 15% off. */
  @IsOptional()
  @IsNumber()
  @Min(-99)
  @Max(500)
  price_modifier_percent?: number;

  @IsOptional()
  @IsEnum(CancellationPolicy)
  cancellation_policy?: CancellationPolicy;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  free_cancellation_days?: number;

  @IsOptional()
  @IsBoolean()
  includes_breakfast?: boolean;

  @IsOptional()
  @IsBoolean()
  includes_parking?: boolean;

  @IsOptional()
  @IsBoolean()
  includes_wifi?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  inclusions?: string[];

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sort_order?: number;
}

export class UpdateRatePlanDto {
  @IsOptional()
  @IsUUID()
  room_type_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsNumber()
  @Min(-99)
  @Max(500)
  price_modifier_percent?: number;

  @IsOptional()
  @IsEnum(CancellationPolicy)
  cancellation_policy?: CancellationPolicy;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  free_cancellation_days?: number;

  @IsOptional()
  @IsBoolean()
  includes_breakfast?: boolean;

  @IsOptional()
  @IsBoolean()
  includes_parking?: boolean;

  @IsOptional()
  @IsBoolean()
  includes_wifi?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  inclusions?: string[];

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sort_order?: number;
}
