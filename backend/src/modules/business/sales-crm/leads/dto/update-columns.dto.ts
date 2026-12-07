import { ArrayMaxSize, IsArray, IsObject } from 'class-validator';

export class UpdateColumnsDto {
  @IsArray() @ArrayMaxSize(100) @IsObject({ each: true }) columns!: Record<string, unknown>[];
}
