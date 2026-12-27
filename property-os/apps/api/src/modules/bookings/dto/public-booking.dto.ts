import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { BookingPackageSelectionDto, GuestDto } from './create-booking.dto';

export class RoomSelectionDto {
  @IsUUID()
  roomTypeId: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  guestCount?: number;
}

export class PublicBookingDto {
  @IsString()
  propertySlug: string;

  @IsOptional()
  @IsUUID()
  roomTypeId?: string;

  @IsOptional()
  @IsUUID()
  roomId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RoomSelectionDto)
  rooms?: RoomSelectionDto[];

  @IsDateString()
  checkIn: string;

  @IsDateString()
  checkOut: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  guestCount?: number;

  @ValidateNested()
  @Type(() => GuestDto)
  guest: GuestDto;

  @IsOptional()
  @IsString()
  specialRequests?: string;

  @IsOptional()
  @IsString()
  promoCode?: string;

  @IsOptional()
  @IsUUID()
  ratePlanId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BookingPackageSelectionDto)
  packages?: BookingPackageSelectionDto[];

  /** The guest ticked the POPIA consent and terms box. */
  @IsOptional()
  @IsBoolean()
  consent?: boolean;

  /** The same for every attempt at one booking. A repeat returns the first booking. */
  @IsOptional()
  @IsUUID()
  requestId?: string;
}

/**
 * Online check-in body. The booking is identified by the guest session
 * (GuestSessionGuard), never by reference + email in the body (audit N5).
 */
export class OnlineCheckInDto {
  @IsOptional()
  @IsString()
  expectedArrivalTime?: string;

  @IsOptional()
  @IsString()
  vehicleRegistration?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  numVehicles?: number;

  @IsOptional()
  @IsString()
  dietaryRequirements?: string;

  @IsOptional()
  @IsString()
  specialRequests?: string;

  @IsOptional()
  @IsString()
  idNumber?: string;
}

export class PublicAvailabilityQueryDto {
  @IsDateString()
  checkIn: string;

  @IsDateString()
  checkOut: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  guests?: number;
}
