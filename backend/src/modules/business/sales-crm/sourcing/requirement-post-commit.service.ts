import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../prisma/prisma.service';
import { SalesCrmEventsService } from '../common/sales-crm-events.service';
import { TrainerMatchingService } from './trainer-matching.service';

/**
 * Work that follows the creation of a lead-origin requirement, after its transaction committed (as the source does):
 * rank trainers and record the outcome. It never throws: a failure is recorded as `requirement.matching_failed` and
 * the requirement stays. Matching is idempotent (it replaces the stored top 10), so running it again is always safe.
 */
@Injectable()
export class RequirementPostCommitService {
  private readonly logger = new Logger(RequirementPostCommitService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly matching: TrainerMatchingService,
    private readonly events: SalesCrmEventsService,
  ) {}

  async afterCreate(requirementId: string, actor: { id: string }): Promise<void> {
    try {
      const outcome = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "sales_requirements" WHERE id = ${requirementId} FOR UPDATE`;
        const requirement = await tx.requirement.findUnique({ where: { id: requirementId }, select: { id: true, title: true, technologyOrTopic: true } });
        if (!requirement) return { envelopes: [] as any[] };
        if (this.matching.parseTechnologies(requirement.technologyOrTopic).length === 0) {
          await tx.salesCrmRequirementActivity.create({ data: { requirementId, activityType: 'NOTE', comment: 'Trainer matching skipped because no technologies were provided', metadata: { reason: 'NO_TECHNOLOGIES' }, createdById: actor.id } });
          return { envelopes: await this.record(tx, 'requirement.unmatched', requirement, actor, 'Trainer matching skipped', 'No technologies were provided for matching.') };
        }
        const matches = await this.matching.calculateAndStoreMatches(tx, requirementId);
        await tx.salesCrmRequirementActivity.create({ data: { requirementId, activityType: 'NOTE', comment: `${matches.length} matching trainer profile(s) found`, metadata: { matchCount: matches.length }, createdById: actor.id } });
        return { envelopes: await this.record(tx, matches.length > 0 ? 'requirement.matched' : 'requirement.unmatched', requirement, actor, 'Trainer matching completed', `${matches.length} matching trainer profile(s) found for "${requirement.title}"`) };
      });
      this.events.deliverAfterCommit(outcome.envelopes);
    } catch (error) {
      this.logger.error(`Trainer matching failed for requirement ${requirementId}`, error as Error);
      try {
        const envelopes = await this.prisma.$transaction(async (tx) => {
          await tx.salesCrmRequirementActivity.create({ data: { requirementId, activityType: 'NOTE', comment: 'Trainer matching failed and can be retried', metadata: { error: error instanceof Error ? error.message.slice(0, 500) : 'Unknown error' }, createdById: actor.id } });
          return this.record(tx, 'requirement.matching_failed', { id: requirementId, title: 'requirement' }, actor, 'Trainer matching failed', 'Trainer matching failed and can be retried.');
        });
        this.events.deliverAfterCommit(envelopes);
      } catch (inner) {
        this.logger.error(`Could not record the matching failure for requirement ${requirementId}`, inner as Error);
      }
    }
  }

  private record(tx: Prisma.TransactionClient, eventType: 'requirement.matched' | 'requirement.unmatched' | 'requirement.matching_failed', requirement: { id: string; title: string }, actor: { id: string }, title: string, message: string) {
    return this.events.record(tx, { eventType, aggregateId: requirement.id, actorId: actor.id, requirementId: requirement.id, title, message, actionUrl: `/sales-crm/requirements-sourcing/${requirement.id}`, metadata: { requirementId: requirement.id } });
  }
}
