import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

/**
 * Request a magic link. Always answered with a generic 200 (no enumeration),
 * so these fields are only ever used server-side to find a matching booking.
 */
export class RequestAccessLinkDto {
  @IsString()
  @IsNotEmpty()
  referenceNumber: string;

  @IsEmail()
  email: string;
}

/** Redeem a magic-link token for a short-lived guest session JWT. */
export class RedeemAccessLinkDto {
  @IsString()
  @IsNotEmpty()
  token: string;
}
