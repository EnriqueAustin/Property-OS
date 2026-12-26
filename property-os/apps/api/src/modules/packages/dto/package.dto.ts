import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { PackagePricingType } from '../entities/package.entity';

export class CreatePackageDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumber()
  @Min(0)
  price: number;

  @IsOptional()
  @IsEnum(PackagePricingType)
  pricingType?: PackagePricingType;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsBoolean()
  availableAtBooking?: boolean;

  @IsOptional()
  @IsBoolean()
  availableAtCheckin?: boolean;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class UpdatePackageDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  price?: number;

  @IsOptional()
  @IsEnum(PackagePricingType)
  pricingType?: PackagePricingType;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  availableAtBooking?: boolean;

  @IsOptional()
  @IsBoolean()
  availableAtCheckin?: boolean;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class AddPackageToBookingDto {
  @IsUUID()
  packageId: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  quantity?: number;
}

/** Guest-portal add-on purchase; the booking comes from the guest session (audit N5). */
export class PublicAddPackageDto {
  @IsUUID()
  packageId: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  quantity?: number;

  @IsOptional()
  @IsIn(['booking', 'checkin'])
  stage?: 'booking' | 'checkin';
}
