import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { PaymentProvider, PaymentType } from '../entities/payment.entity';

export class InitiatePayfastPaymentDto {
  @IsUUID()
  bookingId: string;

  @IsEnum(PaymentType)
  paymentType: PaymentType;

  @IsOptional()
  @IsNumber()
  @Min(1)
  amount?: number;
}

export class InitiateEftPaymentDto {
  @IsUUID()
  bookingId: string;

  @IsEnum(PaymentType)
  paymentType: PaymentType;

  @IsOptional()
  @IsNumber()
  @Min(1)
  amount?: number;
}

export class ConfirmEftPaymentDto {
  @IsOptional()
  @IsString()
  eftReference?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class RecordManualPaymentDto {
  @IsUUID()
  bookingId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  @IsEnum(PaymentType)
  paymentType: PaymentType;

  @IsEnum(PaymentProvider)
  provider: PaymentProvider;

  /** Explicitly allow a payment above the outstanding balance (e.g. a tip or advance). */
  @IsOptional()
  @IsBoolean()
  allowOverpayment?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;
}
