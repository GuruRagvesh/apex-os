import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class CreateTodoDto {
  @Transform(trim) @IsString() @IsNotEmpty({ message: 'Write what needs doing.' }) @MaxLength(200)
  title!: string;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(2000)
  notes?: string | null;

  /** yyyy-MM-dd in company time; `null` for no date. */
  @IsOptional() @Matches(DAY, { message: 'The due date must be written yyyy-MM-dd' })
  dueDate?: string | null;

  @ValidateIf((o) => o.important !== undefined) @IsBoolean()
  important?: boolean;
}

export class UpdateTodoDto {
  @ValidateIf((o) => o.title !== undefined) @Transform(trim) @IsString() @IsNotEmpty({ message: 'Write what needs doing.' }) @MaxLength(200)
  title?: string;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(2000)
  notes?: string | null;

  @IsOptional() @Matches(DAY, { message: 'The due date must be written yyyy-MM-dd' })
  dueDate?: string | null;

  @ValidateIf((o) => o.important !== undefined) @IsBoolean()
  important?: boolean;

  @ValidateIf((o) => o.status !== undefined) @IsIn(['OPEN', 'DONE', 'CANCELLED'])
  status?: 'OPEN' | 'DONE' | 'CANCELLED';
}
