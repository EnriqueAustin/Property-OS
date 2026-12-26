import { IsBoolean, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class UpdatePaymentSettingsDto {
  @IsOptional()
  @IsString()
  payfastMerchantId?: string;

  @IsOptional()
  @IsString()
  payfastMerchantKey?: string;

  @IsOptional()
  @IsString()
  payfastPassphrase?: string;

  @IsOptional()
  @IsBoolean()
  payfastSandbox?: boolean;

  @IsOptional()
  @IsBoolean()
  payfastEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  snapscanEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  eftEnabled?: boolean;

  @IsOptional()
  @IsString()
  eftBankName?: string;

  @IsOptional()
  @IsString()
  eftAccountHolder?: string;

  @IsOptional()
  @IsString()
  eftAccountNumber?: string;

  @IsOptional()
  @IsString()
  eftBranchCode?: string;

  @IsOptional()
  @IsString()
  eftAccountType?: string;

  @IsOptional()
  @IsInt({ message: 'EFT hold must be a whole number of hours' })
  @Min(1, { message: 'EFT hold must be at least 1 hour' })
  @Max(168, { message: 'EFT hold can be at most 168 hours (7 days)' })
  eftHoldHours?: number;
}
