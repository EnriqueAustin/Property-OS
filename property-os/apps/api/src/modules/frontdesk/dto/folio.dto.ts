import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { FolioCategory } from '../entities/folio-item.entity';
import { PaymentProvider } from '../../payments/entities/payment.entity';

export class AddFolioItemDto {
  @IsUUID()
  bookingId: string;

  @IsEnum(FolioCategory)
  category: FolioCategory;

  @IsString()
  @MaxLength(255)
  description: string;

  /** Unit amount, must be greater than 0 (credits are expressed by the category). */
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(10_000_000)
  amount: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  quantity?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  /** Payment / deposit lines only: how the money was received (default cash). */
  @IsOptional()
  @IsEnum(PaymentProvider)
  provider?: PaymentProvider;

  /** Payment / deposit lines only: allow exceeding the outstanding balance. */
  @IsOptional()
  @IsBoolean()
  allowOverpayment?: boolean;
}

export class VoidFolioItemDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class MoveBookingDto {
  @IsUUID()
  roomId: string;

  /** Re-price the remaining nights at the target room type's base rate and post the difference. */
  @IsOptional()
  @IsBoolean()
  reprice?: boolean;
}
