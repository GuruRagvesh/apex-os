import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface CalculatedTrainerMatch {
  trainerId: string;
  trainerName: string;
  matchScore: number;
  matchPercent: number;
  matchedTechnologies: string[];
  missingTechnologies: string[];
  rating: number | null;
  experienceYears: number | null;
  previouslyEmpaneledForClient: boolean;
  rank: number;
}

/** What the ranking needs of a trainer (read from `SalesCrmTrainer`, its feedback and its client links). */
export interface MatchingTrainer {
  id: string;
  firstName: string;
  lastName: string;
  technologies: string[];
  trainingTopics: string[];
  previousClients: string[];
  experienceYears: number | null;
  trainingExperienceYears: number | null;
  data?: unknown;
  feedback: { rating: number }[];
  clientMappings?: { id: string }[];
  requirementMappings?: { id: string }[];
}

/**
 * Trainer ranking, ported from the standalone CRM (`trainer-matching.service.ts`) without changing the formula:
 * technology match percent, tiers (100%, 60%, 30%, any), empanelment bonus, rating and experience, top 10 stored.
 * The only adaptations are the model names (`SalesCrmTrainer`, `SalesCrmRequirementTrainerMatch`) and that a
 * recalculation replaces the stored rows inside the caller's transaction.
 */
@Injectable()
export class TrainerMatchingService {
  /** Parses and normalises technology/topic strings into distinct items (case-insensitive), keeping the first spelling. */
  parseTechnologies(input?: string | string[] | null): string[] {
    if (!input) return [];
    const rawList = Array.isArray(input) ? input : input.split(/[,;\n/]+/);
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of rawList) {
      const trimmed = item.trim();
      if (!trimmed) continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(trimmed);
      }
    }
    return result;
  }

  /** Exact, substring and token-overlap matching, with the source's guards against look-alike tools. */
  isSkillMatch(reqTech: string, trainerSkill: string): boolean {
    const r = reqTech.trim().toLowerCase();
    const t = trainerSkill.trim().toLowerCase();
    if (!r || !t) return false;
    if (r === t) return true;
    if ((r === 'java' && t.includes('javascript')) || (t === 'java' && r.includes('javascript'))) return false;
    if ((r === 'c' && (t.includes('c++') || t.includes('c#'))) || (t === 'c' && (r.includes('c++') || r.includes('c#')))) return false;
    if ((r === 'sql' && t.includes('nosql')) || (t === 'sql' && r.includes('nosql'))) return false;
    if (t.includes(r) || r.includes(t)) return true;
    const rTokens = r.split(/[\s\-._/]+/).filter(Boolean);
    const tTokens = t.split(/[\s\-._/]+/).filter(Boolean);
    for (const rt of rTokens) if (rt.length > 1 && tTokens.includes(rt)) return true;
    return false;
  }

  /** Ranks candidates for one requirement. Pure: the same input always gives the same top 10. */
  rank(requirement: { technologyOrTopic?: string | null; clientName?: string | null }, trainers: MatchingTrainer[]): CalculatedTrainerMatch[] {
    const requiredTechs = this.parseTechnologies(requirement.technologyOrTopic);
    const clientName = requirement.clientName?.toLowerCase() ?? '';
    const candidates: CalculatedTrainerMatch[] = [];

    for (const trainer of trainers) {
      const skills = [...(trainer.technologies || []), ...(trainer.trainingTopics || [])];
      const hasClientMapping = Array.isArray(trainer.clientMappings) && trainer.clientMappings.length > 0;
      const hasApprovedReq = Array.isArray(trainer.requirementMappings) && trainer.requirementMappings.length > 0;
      const inPreviousClients = Boolean(clientName) && (trainer.previousClients || []).some((c) => c.trim().toLowerCase() === clientName);
      const previouslyEmpaneledForClient = Boolean(hasClientMapping || hasApprovedReq || inPreviousClients);

      let rating: number | null = null;
      if (trainer.feedback && trainer.feedback.length > 0) {
        rating = Math.round((trainer.feedback.reduce((acc, f) => acc + f.rating, 0) / trainer.feedback.length) * 10) / 10;
      } else if (trainer.data && typeof (trainer.data as Record<string, unknown>).rating === 'number') {
        rating = (trainer.data as Record<string, unknown>).rating as number;
      }
      const experienceYears = trainer.experienceYears ?? trainer.trainingExperienceYears ?? 0;

      let matchedTechnologies: string[] = [];
      let missingTechnologies: string[] = [];
      let matchPercent = 0;
      if (requiredTechs.length > 0) {
        matchedTechnologies = requiredTechs.filter((req) => skills.some((skill) => this.isSkillMatch(req, skill)));
        missingTechnologies = requiredTechs.filter((req) => !skills.some((skill) => this.isSkillMatch(req, skill)));
        matchPercent = Math.round((matchedTechnologies.length / requiredTechs.length) * 100);
      }
      // A requirement that names technologies only ranks trainers with at least one match.
      if (requiredTechs.length > 0 && matchedTechnologies.length === 0) continue;

      const tierScore = matchPercent === 100 ? 100000 : matchPercent >= 60 ? 60000 : matchPercent >= 30 ? 30000 : 10000;
      const matchScore = tierScore + matchPercent * 100 + (previouslyEmpaneledForClient ? 5000 : 0) + (rating ?? 0) * 100 + experienceYears * 10;
      candidates.push({
        trainerId: trainer.id,
        trainerName: `${trainer.firstName} ${trainer.lastName}`.trim(),
        matchScore, matchPercent, matchedTechnologies, missingTechnologies, rating, experienceYears, previouslyEmpaneledForClient, rank: 0,
      });
    }

    const tier = (p: number) => (p === 100 ? 4 : p >= 60 ? 3 : p >= 30 ? 2 : p > 0 ? 1 : 0);
    candidates.sort((a, b) => {
      if (tier(a.matchPercent) !== tier(b.matchPercent)) return tier(b.matchPercent) - tier(a.matchPercent);
      if (a.matchPercent !== b.matchPercent) return b.matchPercent - a.matchPercent;
      if (a.previouslyEmpaneledForClient !== b.previouslyEmpaneledForClient) return a.previouslyEmpaneledForClient ? -1 : 1;
      if ((a.rating ?? 0) !== (b.rating ?? 0)) return (b.rating ?? 0) - (a.rating ?? 0);
      if ((a.experienceYears ?? 0) !== (b.experienceYears ?? 0)) return (b.experienceYears ?? 0) - (a.experienceYears ?? 0);
      // The source ends on the name only; the id makes the order total, so a recalculation is byte-for-byte repeatable.
      return a.trainerName.localeCompare(b.trainerName) || a.trainerId.localeCompare(b.trainerId);
    });
    return candidates.slice(0, 10).map((match, index) => ({ ...match, rank: index + 1 }));
  }

  /** Computes the top 10 for a requirement and replaces its stored matches. Call inside a transaction that holds the requirement row lock. */
  async calculateAndStoreMatches(tx: Prisma.TransactionClient, requirementId: string): Promise<CalculatedTrainerMatch[]> {
    const requirement = await tx.requirement.findUnique({ where: { id: requirementId }, include: { client: { select: { companyName: true } } } });
    if (!requirement) return [];
    const trainers = await tx.salesCrmTrainer.findMany({
      where: { status: 'Active', archivedAt: null },
      select: {
        id: true, firstName: true, lastName: true, technologies: true, trainingTopics: true, previousClients: true, experienceYears: true, trainingExperienceYears: true, data: true,
        feedback: { select: { rating: true } },
        clients: requirement.clientId ? { where: { clientId: requirement.clientId, status: 'ACTIVE' }, select: { id: true } } : false,
        requirementMappings: requirement.clientId ? { where: { requirement: { clientId: requirement.clientId }, status: 'APPROVED' }, select: { id: true } } : false,
      } as any,
    });
    const candidates = (trainers as any[]).map((trainer) => ({ ...trainer, clientMappings: trainer.clients }));
    const top10 = this.rank({ technologyOrTopic: requirement.technologyOrTopic, clientName: requirement.client?.companyName }, candidates);
    await tx.salesCrmRequirementTrainerMatch.deleteMany({ where: { requirementId } });
    if (top10.length > 0) {
      await tx.salesCrmRequirementTrainerMatch.createMany({
        data: top10.map((m) => ({
          requirementId, trainerId: m.trainerId, matchScore: m.matchScore, matchPercent: m.matchPercent, matchedTechnologies: m.matchedTechnologies,
          missingTechnologies: m.missingTechnologies, rating: m.rating, experienceYears: m.experienceYears, previouslyEmpaneledForClient: m.previouslyEmpaneledForClient, rank: m.rank,
        })),
      });
    }
    return top10;
  }
}
