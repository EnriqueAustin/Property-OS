import { IsBoolean, IsEmail, IsEnum, IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { InvoiceType } from '../entities/invoice.entity';

export class GenerateInvoiceDto {
  @IsOptional()
  @IsEnum(InvoiceType)
  type?: InvoiceType;

  @IsOptional()
  @IsBoolean()
  includeVat?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  vatRate?: number;
}

export class CreateCreditNoteDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  refundAmount: number;

  @IsOptional()
  @IsUUID()
  invoiceId?: string;
}

/** Query for the public guest invoice lookup (B2): scoped by property slug + guest email. */
export class PublicInvoiceLookupQueryDto {
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  propertySlug: string;
}
