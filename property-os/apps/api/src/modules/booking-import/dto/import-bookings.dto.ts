import { IsIn, IsOptional } from 'class-validator';

/** Multipart fields arrive as text. */
export class ImportBookingsDto {
  @IsOptional()
  @IsIn(['true', 'false'])
  skipErrors?: 'true' | 'false';
}
