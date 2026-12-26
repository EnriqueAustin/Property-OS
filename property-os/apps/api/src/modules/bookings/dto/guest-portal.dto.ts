import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * DTOs for the guest-portal routes. These bodies were previously typed as
 * inline object literals, which the global ValidationPipe silently skips (no
 * whitelist, no type checks). Each route now binds a real class-validator DTO
 * so the global `whitelist`/`forbidNonWhitelisted` settings apply.
 *
 * The sensitive actions (cancel, modify, payment initiate, full details) now
 * authenticate with a magic-link guest session (audit S4), so the reference
 * number and email are taken from the verified JWT rather than the request
 * body. Those DTOs therefore carry only the action-specific fields.
 */

/** Public, status-only lookup — ref + email, no magic link required. */
export class BookingLookupDto {
  @IsString()
  @IsNotEmpty()
  referenceNumber: string;

  @IsEmail()
  email: string;
}

/** Guest-session route: the booking is identified by the session. */
export class PublicPaymentInitiateDto {
  @IsString()
  @IsNotEmpty()
  paymentType: string;
}

/** Guest-session route: the booking is identified by the session. */
export class GuestCancelBookingDto {
  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsBoolean()
  cancelGroup?: boolean;
}

/** Guest-session route: the booking is identified by the session. */
export class GuestModifyBookingDto {
  @IsOptional()
  @IsDateString()
  checkIn?: string;

  @IsOptional()
  @IsDateString()
  checkOut?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  guestCount?: number;

  @IsOptional()
  @IsString()
  specialRequests?: string;
}

export class TrackBookingProgressDto {
  /** The published property's public slug (audit N4: raw property ids are not accepted). */
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  propertySlug: string;

  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsDateString()
  checkIn?: string;

  @IsOptional()
  @IsDateString()
  checkOut?: string;

  @IsOptional()
  @IsUUID()
  roomTypeId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  guestCount?: number;

  @IsInt()
  @Min(0)
  stepReached: number;

  @IsOptional()
  @IsNumber()
  estimatedTotal?: number;
}
