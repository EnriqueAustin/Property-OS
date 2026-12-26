import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsBoolean,
  IsUUID,
  Min,
  Max,
} from 'class-validator';
import { PricingRuleType } from '../entities/pricing-rule.entity';

export class CreatePricingRuleDto {
  @IsString()
  name: string;

  @IsEnum(PricingRuleType)
  rule_type: PricingRuleType;

  @IsNumber()
  @Min(-100)
  @Max(500)
  modifier_percent: number;

  @IsOptional()
  @IsUUID()
  room_type_id?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1095)
  days_before_checkin?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  min_nights?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  occupancy_threshold_percent?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  priority?: number;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}

export class BulkCreatePricingRuleDto {
  @IsString()
  name: string;

  @IsEnum(PricingRuleType)
  rule_type: PricingRuleType;

  @IsNumber()
  @Min(-100)
  @Max(500)
  modifier_percent: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1095)
  days_before_checkin?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  min_nights?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  occupancy_threshold_percent?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  priority?: number;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsUUID('all', { each: true })
  property_ids: string[];
}

export class UpdatePricingRuleDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsEnum(PricingRuleType)
  rule_type?: PricingRuleType;

  @IsOptional()
  @IsNumber()
  @Min(-100)
  @Max(500)
  modifier_percent?: number;

  @IsOptional()
  @IsUUID()
  room_type_id?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1095)
  days_before_checkin?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  min_nights?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  occupancy_threshold_percent?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  priority?: number;

  @IsOptional()
  @IsBoolean()
  is_active?: boolean;
}
