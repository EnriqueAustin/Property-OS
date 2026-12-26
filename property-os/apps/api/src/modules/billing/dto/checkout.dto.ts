import { IsIn, IsString } from 'class-validator';

export class CheckoutDto {
  @IsString()
  @IsIn(['starter', 'professional', 'business'])
  planCode: string;
}
