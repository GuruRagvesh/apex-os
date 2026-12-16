import { IsOptional, IsString, MaxLength } from 'class-validator';

/** A personal card from "Send wishes": the colour picked and the sender's own words. */
export class SendWishDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  cardStyle?: string;

  /** Checked again in the service (200 characters after tidying spaces). */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  message?: string;
}
