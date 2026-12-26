import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class UpsertEmailTemplateDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  subject: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50000)
  bodyHtml: string;
}
