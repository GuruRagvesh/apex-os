import { OmitType, PartialType } from '@nestjs/mapped-types';
import { CreateLeadDto } from './create-lead.dto';

/** Same fields as create, all optional; owner, stage and entry type have their own routes or are fixed. */
export class UpdateLeadDto extends PartialType(OmitType(CreateLeadDto, ['ownerId', 'leadStage', 'entryType'] as const)) {}
