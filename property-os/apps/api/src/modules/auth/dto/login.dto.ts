import { IsEmail, IsOptional, IsString, Length, Matches, MaxLength, MinLength } from 'class-validator';
import { Transform } from 'class-transformer';

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class LoginDto {
  @Transform(normalizeEmail)
  @IsEmail()
  email: string;

  @IsString()
  password: string;
}

export class RefreshTokenDto {
  // Optional: cookie-based clients send the refresh token as an httpOnly cookie.
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class LogoutDto {
  @IsOptional()
  @IsString()
  refreshToken?: string;
}

export class ForgotPasswordDto {
  @Transform(normalizeEmail)
  @IsEmail()
  email: string;
}

export class ResetPasswordDto {
  @IsString()
  token: string;

  @IsString()
  @MinLength(8)
  @Matches(/[A-Z]/, { message: 'Password must contain at least one uppercase letter' })
  @Matches(/\d/, { message: 'Password must contain at least one digit' })
  newPassword: string;
}

export class GoogleExchangeDto {
  @IsString()
  code: string;
}

export class VerifyEmailDto {
  @IsString()
  token: string;
}

export class TwoFactorVerifyDto {
  @IsString()
  challengeToken: string;

  // 6-digit TOTP code or an 8+ char recovery code.
  @IsString()
  @Length(6, 32)
  code: string;
}

export class TwoFactorCodeDto {
  @IsString()
  @Length(6, 10)
  code: string;
}

export class DisableTwoFactorDto {
  // Either a current TOTP code or the account password disables 2FA.
  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  password?: string;
}

export class ImpersonationStartDto {
  // A short-lived access token minted by the admin impersonation endpoint.
  @IsString()
  token: string;
}

export class ChangePasswordDto {
  @IsString()
  currentPassword: string;

  @IsString()
  @MinLength(8)
  @Matches(/[A-Z]/, { message: 'Password must contain at least one uppercase letter' })
  @Matches(/\d/, { message: 'Password must contain at least one digit' })
  newPassword: string;
}

export class InvitationTokenDto {
  @IsString()
  @MaxLength(200)
  token: string;
}

export class AcceptInviteDto {
  @IsString()
  @MaxLength(200)
  token: string;

  @IsString()
  @MinLength(8)
  @Matches(/[A-Z]/, { message: 'Password must contain at least one uppercase letter' })
  @Matches(/\d/, { message: 'Password must contain at least one digit' })
  password: string;
}
