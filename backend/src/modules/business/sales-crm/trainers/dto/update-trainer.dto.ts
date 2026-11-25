import { PartialType } from '@nestjs/mapped-types';
import { IsDateString, IsDefined } from 'class-validator';
import { CreateTrainerDto } from './create-trainer.dto';

/**
 * Same fields as create, all optional, plus the stale-edit guard (D13-16): `expectedUpdatedAt` is the `updatedAt`
 * of the version the editor loaded and is required, so an update can never overwrite someone else's change silently.
 */
export class UpdateTrainerDto extends PartialType(CreateTrainerDto) {
  @IsDefined({ message: 'expectedUpdatedAt is required' }) @IsDateString() expectedUpdatedAt!: string;
}
