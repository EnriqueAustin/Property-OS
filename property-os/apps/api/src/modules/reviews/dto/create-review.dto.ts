import {
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ReviewStatus } from '../entities/review.entity';

/** Rating fields shared by the admin and public review payloads. */
export class ReviewRatingsDto {
  @IsInt()
  @Min(1)
  @Max(5)
  overallRating: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  cleanlinessRating?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  comfortRating?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  locationRating?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  valueRating?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  serviceRating?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}

export class CreateReviewDto extends ReviewRatingsDto {
  @IsUUID()
  bookingId: string;
}

// The public portal identifies the booking by reference + email, so it must not
// inherit the admin `bookingId` requirement (UAT T08-F6).
export class SubmitPublicReviewDto extends ReviewRatingsDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  referenceNumber: string;

  @IsEmail()
  @MaxLength(255)
  email: string;
}

export class OwnerResponseDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  response: string;
}

export class UpdateReviewStatusDto {
  @IsEnum(ReviewStatus)
  status: ReviewStatus;
}
