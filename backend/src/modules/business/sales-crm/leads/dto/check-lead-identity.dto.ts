import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CheckLeadIdentityDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  phone!: string;
}
