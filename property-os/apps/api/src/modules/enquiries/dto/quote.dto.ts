import {
  Equals,
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsYmd, PHONE_PATTERN, Trimmed } from './common';

const MAX_AMOUNT = 9_999_999;

export class QuotePreviewDto {
  @IsUUID(undefined, { message: 'Please choose a room type' })
  roomTypeId: string;

  @IsOptional()
  @IsUUID(undefined, { message: 'Please choose a rate plan from the list' })
  ratePlanId?: string | null;

  @IsYmd('Check-in')
  checkIn: string;

  @IsYmd('Check-out')
  checkOut: string;

  @IsInt({ message: 'Number of guests must be a whole number' })
  @Min(1, { message: 'There must be at least 1 guest' })
  @Max(100, { message: 'Number of guests can be at most 100' })
  guestCount: number;
}

export class SendQuoteDto extends QuotePreviewDto {
  /** Staff price for the whole stay. Leave out to use the calculated price. */
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'The price must be an amount in rand and cents' },
  )
  @Min(0, { message: 'The price cannot be negative' })
  @Max(MAX_AMOUNT, { message: 'The price is too large' })
  total?: number | null;

  /** Leave out to use the property's deposit percentage. 0 means no deposit. */
  @IsOptional()
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'The deposit must be an amount in rand and cents' },
  )
  @Min(0, { message: 'The deposit cannot be negative' })
  @Max(MAX_AMOUNT, { message: 'The deposit is too large' })
  depositAmount?: number | null;

  @Trimmed()
  @IsOptional()
  @IsString()
  @MaxLength(2000, { message: 'The note can be at most 2000 characters' })
  note?: string | null;

  @IsOptional()
  @IsInt({ message: 'Days the quote stays open must be a whole number' })
  @Min(1, { message: 'A quote must stay open for at least 1 day' })
  @Max(60, { message: 'A quote can stay open for at most 60 days' })
  validForDays?: number;

  /** Set false to only get the link and WhatsApp message. */
  @IsOptional()
  @IsBoolean()
  sendEmail?: boolean;
}

export class AcceptQuoteDto {
  @Trimmed()
  @IsNotEmpty({ message: 'Please enter your first name' })
  @IsString()
  @MaxLength(100)
  firstName: string;

  @Trimmed()
  @IsNotEmpty({ message: 'Please enter your surname' })
  @IsString()
  @MaxLength(100)
  lastName: string;

  @Trimmed()
  @IsEmail({}, { message: 'Please enter a valid email address' })
  @MaxLength(255)
  email: string;

  @Trimmed()
  @IsOptional()
  @Matches(PHONE_PATTERN, { message: 'Please check your phone number' })
  @MaxLength(20, { message: 'Please check your phone number' })
  phone?: string | null;

  @Trimmed()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  specialRequests?: string | null;

  @Equals(true, { message: 'Please accept the booking terms to continue' })
  acceptTerms: boolean;

  @IsOptional()
  @IsBoolean()
  marketingConsent?: boolean;
}
