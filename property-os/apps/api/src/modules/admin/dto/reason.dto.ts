import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/**
 * A mandatory free-text reason, recorded on the audit entry for any
 * sensitive back-office action (suspend, unsuspend, impersonate).
 */
export class ReasonDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
