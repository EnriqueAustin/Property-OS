import {
  ArrayNotEmpty,
  IsArray,
  IsUrl,
  MaxLength,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsInt,
  Min,
} from 'class-validator';
import { ConsentType } from '../entities/guest-consent.entity';

// The booking and email come from the guest session, not the body, and public
// consent never accepts PII fields (UAT T07-F6).
export class GrantConsentDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsEnum(ConsentType, { each: true })
  consentTypes: ConsentType[];
}

export class WithdrawConsentDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsEnum(ConsentType, { each: true })
  consentTypes: ConsentType[];
}

export class ErasureRequestDto {
  @IsString()
  referenceNumber: string;

  @IsEmail()
  email: string;
}

export class ConfirmErasureDto {
  @IsString()
  token: string;
}

export class CancelErasureDto {
  @IsString()
  referenceNumber: string;

  @IsEmail()
  email: string;
}

export class UpdateRetentionSettingsDto {
  @IsOptional()
  @IsInt()
  @Min(30)
  guestDataRetentionDays?: number;

  @IsOptional()
  @IsInt()
  @Min(365)
  bookingDataRetentionDays?: number;

  @IsOptional()
  @IsInt()
  @Min(365)
  paymentDataRetentionDays?: number;

  @IsOptional()
  @IsBoolean()
  autoAnonymizeExpired?: boolean;

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(2048)
  privacyPolicyUrl?: string;

  @IsOptional()
  @IsEmail()
  dataOfficerEmail?: string;
}
