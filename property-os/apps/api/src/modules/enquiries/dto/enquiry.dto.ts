import { Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { EnquiryChannel, EnquiryStatus } from '../entities/enquiry.entity';
import { IsYmd, PHONE_PATTERN, Trimmed } from './common';

class EnquiryDetailsDto {
  @Trimmed()
  @IsOptional()
  @IsEmail({}, { message: 'Please check the email address' })
  @MaxLength(255)
  email?: string | null;

  @Trimmed()
  @IsOptional()
  @Matches(PHONE_PATTERN, { message: 'Please check the phone number' })
  phone?: string | null;

  @Trimmed()
  @IsOptional()
  @IsString()
  @MaxLength(4000, { message: 'The message can be at most 4000 characters' })
  message?: string | null;

  @Trimmed()
  @IsOptional()
  @IsYmd('Check-in')
  checkIn?: string | null;

  @Trimmed()
  @IsOptional()
  @IsYmd('Check-out')
  checkOut?: string | null;

  @IsOptional()
  @IsInt({ message: 'Number of guests must be a whole number' })
  @Min(1, { message: 'There must be at least 1 guest' })
  @Max(100, { message: 'Number of guests can be at most 100' })
  guestCount?: number;

  @Trimmed()
  @IsOptional()
  @IsUUID(undefined, { message: 'Please choose a room type from the list' })
  roomTypeId?: string | null;
}

export class CreateEnquiryDto extends EnquiryDetailsDto {
  @Trimmed()
  @IsNotEmpty({ message: 'Please give the guest a name' })
  @IsString()
  @MaxLength(200)
  guestName: string;

  @IsEnum(EnquiryChannel, { message: 'Please say how the enquiry arrived' })
  channel: EnquiryChannel;

  @Trimmed()
  @IsOptional()
  @IsYmd('Follow-up')
  followUpOn?: string | null;
}

/** Send null to clear an optional field; leave a field out to keep it. */
export class UpdateEnquiryDto extends EnquiryDetailsDto {
  @IsOptional()
  @IsString()
  @Matches(/\S/, { message: 'Please give the guest a name' })
  @MaxLength(200)
  guestName?: string;

  @IsOptional()
  @IsEnum(EnquiryChannel, { message: 'Please say how the enquiry arrived' })
  channel?: EnquiryChannel;

  @Trimmed()
  @IsOptional()
  @IsYmd('Follow-up')
  followUpOn?: string | null;
}

export class WebsiteEnquiryDto extends EnquiryDetailsDto {
  @Trimmed()
  @IsNotEmpty({ message: 'Please tell us your name' })
  @IsString()
  @MaxLength(200)
  guestName: string;

  /** Hidden from people on the form; only automated submissions fill it in. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  website?: string;
}

export class MarkLostDto {
  @Trimmed()
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'The reason can be at most 500 characters' })
  reason?: string | null;
}

export class ListEnquiriesQueryDto {
  @IsOptional()
  @IsEnum(EnquiryStatus, { message: 'Unknown enquiry status' })
  status?: EnquiryStatus;

  @IsOptional()
  @IsIn(['due'], { message: 'followUp can only be "due"' })
  followUp?: 'due';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
