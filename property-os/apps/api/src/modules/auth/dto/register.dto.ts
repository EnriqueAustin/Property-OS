import { Equals, IsBoolean, IsEmail, IsOptional, IsString, MinLength, Matches } from 'class-validator';
import { Transform } from 'class-transformer';

export class RegisterDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  @Matches(/(?=.*[A-Z])(?=.*\d)/, {
    message: 'Password must contain at least 1 uppercase letter and 1 number',
  })
  password: string;

  @IsString()
  first_name: string;

  @IsString()
  last_name: string;

  @IsOptional()
  @IsString()
  phone?: string;

  // Terms-of-Service acceptance is mandatory at signup (POPIA / operator agreement).
  @IsBoolean()
  @Equals(true, { message: 'You must accept the Terms of Service to register' })
  acceptTerms: boolean;

  // Selected plan slug (optional; W-E's signup funnel passes this through).
  @IsOptional()
  @IsString()
  plan?: string;
}
