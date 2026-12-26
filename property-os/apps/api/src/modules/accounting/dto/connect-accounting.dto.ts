import { IsBoolean, IsEnum,IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { AccountingProviderType } from '../entities/accounting-connection.entity';

export class ConnectAccountingDto {
  @IsEnum(AccountingProviderType)
  providerType: AccountingProviderType;
}

export class OAuthCallbackDto {
  @IsString()
  @IsNotEmpty()
  code: string;

  @IsString()
  @IsOptional()
  state?: string;
}

export class UpdateConnectionSettingsDto {
  @IsString()
  @IsOptional()
  defaultRevenueAccountCode?: string;

  @IsString()
  @IsOptional()
  defaultTaxType?: string;

  @IsBoolean()
  @IsOptional()
  autoSyncEnabled?: boolean;

  @IsBoolean()
  @IsOptional()
  syncInvoices?: boolean;

  @IsBoolean()
  @IsOptional()
  syncPayments?: boolean;

  @IsBoolean()
  @IsOptional()
  syncCreditNotes?: boolean;
}
