import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { RefundReason } from '../entities/refund.entity';

export class CreateRefundDto {
  @IsUUID()
  bookingId: string;

  @IsUUID()
  originalPaymentId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  @IsEnum(RefundReason)
  reason: RefundReason;

  @IsOptional()
  @IsString()
  reasonDetails?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class ApproveRefundDto {
  @IsOptional()
  @IsString()
  notes?: string;
}

export class RejectRefundDto {
  @IsString()
  reason: string;
}

export class SettleRefundDto {
  /** Whether the guest really got the money, as seen in the PayFast dashboard. */
  @IsBoolean()
  paid: boolean;
}
