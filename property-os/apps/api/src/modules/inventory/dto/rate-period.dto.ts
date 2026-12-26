import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateRatePeriodDto {
  @IsString()
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsUUID()
  room_type_id?: string;

  @IsDateString()
  start_date: string;

  @IsDateString()
  end_date: string;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Max(10000000)
  price_override?: number;

  @IsOptional()
  // Percentage adjustment, e.g. 40 = +40%, -20 = -20%. NOT a multiplier.
  @IsNumber()
  @Min(-99)
  @Max(500)
  price_modifier?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  min_stay?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  max_stay?: number;

  @IsOptional()
  @IsBoolean()
  closed_to_arrival?: boolean;

  @IsOptional()
  @IsBoolean()
  closed_to_departure?: boolean;

  @IsOptional()
  @IsBoolean()
  stop_sell?: boolean;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class UpdateRatePeriodDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsUUID()
  room_type_id?: string;

  @IsOptional()
  @IsDateString()
  start_date?: string;

  @IsOptional()
  @IsDateString()
  end_date?: string;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Max(10000000)
  price_override?: number;

  @IsOptional()
  // Percentage adjustment, e.g. 40 = +40%, -20 = -20%. NOT a multiplier.
  @IsNumber()
  @Min(-99)
  @Max(500)
  price_modifier?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  min_stay?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  max_stay?: number;

  @IsOptional()
  @IsBoolean()
  closed_to_arrival?: boolean;

  @IsOptional()
  @IsBoolean()
  closed_to_departure?: boolean;

  @IsOptional()
  @IsBoolean()
  stop_sell?: boolean;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}
