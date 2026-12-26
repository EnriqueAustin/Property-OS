import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Min,
  Matches,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { DiscountType } from '../entities/promo-code.entity';

/** Percentage discounts must be in (0, 100]; fixed discounts must be > 0. */
@ValidatorConstraint({ name: 'discountValueInRange', async: false })
export class DiscountValueInRange implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return false;
    const type = (args.object as { discountType?: DiscountType }).discountType;
    if (type === DiscountType.PERCENTAGE) return value <= 100;
    return true;
  }
  defaultMessage(args: ValidationArguments): string {
    const type = (args.object as { discountType?: DiscountType }).discountType;
    return type === DiscountType.PERCENTAGE
      ? 'discountValue must be greater than 0 and at most 100 for percentage promos'
      : 'discountValue must be greater than 0';
  }
}

export class CreatePromoCodeDto {
  @IsString()
  @MaxLength(50)
  @Matches(/^[A-Z0-9_-]+$/, { message: 'Code must be uppercase alphanumeric (A-Z, 0-9, -, _)' })
  code: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;

  @IsEnum(DiscountType)
  discountType: DiscountType;

  @IsNumber()
  @IsPositive()
  @Validate(DiscountValueInRange)
  discountValue: number;

  @IsOptional()
  @IsDateString()
  validFrom?: string;

  @IsOptional()
  @IsDateString()
  validTo?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  usageLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  minNights?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  minAmount?: number;
}

export class UpdatePromoCodeDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  description?: string;

  @IsOptional()
  @IsEnum(DiscountType)
  discountType?: DiscountType;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Validate(DiscountValueInRange)
  discountValue?: number;

  @IsOptional()
  @IsDateString()
  validFrom?: string;

  @IsOptional()
  @IsDateString()
  validTo?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  usageLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  minNights?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  minAmount?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ValidatePromoCodeDto {
  @IsString()
  code: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  nights?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  totalAmount?: number;
}

/**
 * Body for the public POST /public/promo-codes/validate route. Must be a real
 * class (not an intersection type) so the global ValidationPipe runs (C14).
 */
export class PublicValidatePromoCodeDto extends ValidatePromoCodeDto {
  @IsString()
  @MaxLength(255)
  propertySlug: string;
}
