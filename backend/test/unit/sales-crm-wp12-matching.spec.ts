import { TrainerMatchingService } from '../../src/modules/business/sales-crm/sourcing/trainer-matching.service';

/** Ported from the standalone CRM's `trainer-matching.service.spec.ts` (same fixtures, same expectations); only the model names differ. */
describe('WP-12 trainer matching: parity with the standalone CRM', () => {
  const service = new TrainerMatchingService();

  describe('parseTechnologies', () => {
    it('parses comma, semicolon, slash, newline separated technologies', () => {
      expect(service.parseTechnologies('React, Node.js; AWS / Docker\nKubernetes, react')).toEqual(['React', 'Node.js', 'AWS', 'Docker', 'Kubernetes']);
    });
    it('handles arrays and nulls cleanly', () => {
      expect(service.parseTechnologies(['Python', 'Django', 'python'])).toEqual(['Python', 'Django']);
      expect(service.parseTechnologies(null)).toEqual([]);
      expect(service.parseTechnologies('')).toEqual([]);
    });
  });

  describe('isSkillMatch', () => {
    it('matches exact skills regardless of case', () => {
      expect(service.isSkillMatch('DevOps', 'devops')).toBe(true);
      expect(service.isSkillMatch('AWS', 'aws')).toBe(true);
    });
    it('matches substrings and token variations like GitHub vs GitHub Actions or Azure DevOps', () => {
      expect(service.isSkillMatch('GitHub', 'GitHub Actions')).toBe(true);
      expect(service.isSkillMatch('Devops', 'Azure DevOps')).toBe(true);
      expect(service.isSkillMatch('AWS', 'AWS Cloud Architect')).toBe(true);
      expect(service.isSkillMatch('React', 'React.js')).toBe(true);
    });
    it('prevents false-positive matches for Java vs JavaScript, C vs C++, and SQL vs NoSQL', () => {
      expect(service.isSkillMatch('Java', 'JavaScript')).toBe(false);
      expect(service.isSkillMatch('JavaScript', 'Java')).toBe(false);
      expect(service.isSkillMatch('C', 'C++')).toBe(false);
      expect(service.isSkillMatch('C', 'C#')).toBe(false);
      expect(service.isSkillMatch('SQL', 'NoSQL')).toBe(false);
    });
  });

  const trainer = (over: Record<string, any>) => ({ trainingTopics: [], feedback: [], clients: [], requirementMappings: [], previousClients: [], data: {}, trainingExperienceYears: null, ...over });
  const mockTrainers = [
    trainer({ id: 'trainer-0-percent', firstName: 'Zero', lastName: 'Match', technologies: ['Python', 'Django'], experienceYears: 10, data: { rating: 5 } }),
    trainer({ id: 'trainer-rohan', firstName: 'Rohan', lastName: 'Kapoor', technologies: ['Azure', 'DevOps', 'GitHub Actions'], experienceYears: 12, data: { rating: 4.0 } }),
    trainer({ id: 'trainer-arjun', firstName: 'Arjun', lastName: 'Bose', technologies: ['GCP', 'BigQuery', 'Dataflow'], experienceYears: 16, data: { rating: 4.0 } }),
    trainer({ id: 'trainer-aarav', firstName: 'Aarav', lastName: 'Menon', technologies: ['AWS', 'Terraform', 'Kubernetes'], experienceYears: 8, data: { rating: 4.0 } }),
    trainer({ id: 'trainer-full', firstName: 'Full', lastName: 'Master', technologies: ['DevOps', 'AWS', 'GitHub Actions', 'GCP'], experienceYears: 5, data: { rating: 4.5 }, feedback: [{ rating: 5 }], clients: [{ id: 'map-1' }], previousClients: ['Acme Corp'] }),
    trainer({ id: 'trainer-3-techs', firstName: 'Three', lastName: 'Techs', technologies: ['DevOps', 'AWS', 'GCP'], experienceYears: 7, data: { rating: 4.2 } }),
  ];
  const requirement = { id: 'req-1', title: 'Dev training cohort', technologyOrTopic: 'Devops, AWS, GitHub, GCP', clientId: 'client-1', client: { companyName: 'Acme Corp' } };

  function tx(trainers: any[], req: any = requirement) {
    return {
      requirement: { findUnique: jest.fn().mockResolvedValue(req) },
      salesCrmTrainer: { findMany: jest.fn().mockResolvedValue(trainers) },
      salesCrmRequirementTrainerMatch: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 5 }) },
    };
  }

  it('ranks all 4 techs (100%) first, then >=60%, then >=30%, then at least 1 tech (25%), and excludes 0%', async () => {
    const results = await service.calculateAndStoreMatches(tx(mockTrainers) as any, 'req-1');
    expect(results.some((r) => r.trainerId === 'trainer-0-percent')).toBe(false);
    expect(results).toHaveLength(5);
    expect([results[0].trainerId, results[0].matchPercent, results[0].rank]).toEqual(['trainer-full', 100, 1]);
    expect([results[1].trainerId, results[1].matchPercent, results[1].rank]).toEqual(['trainer-3-techs', 75, 2]);
    expect([results[2].trainerId, results[2].matchPercent, results[2].rank]).toEqual(['trainer-rohan', 50, 3]);
    expect(results[2].matchedTechnologies).toEqual(['Devops', 'GitHub']);
    expect([results[3].trainerId, results[3].matchPercent, results[3].rank]).toEqual(['trainer-arjun', 25, 4]);
    expect([results[4].trainerId, results[4].matchPercent, results[4].rank]).toEqual(['trainer-aarav', 25, 5]);
  });

  it('returns an empty array if the requirement is not found, and stores nothing', async () => {
    const t = tx([], null);
    expect(await service.calculateAndStoreMatches(t as any, 'nope')).toEqual([]);
    expect(t.salesCrmRequirementTrainerMatch.deleteMany).not.toHaveBeenCalled();
  });

  describe('score formula (unchanged from the source)', () => {
    it('is tier + percent x 100 + 5,000 empanelment + rating x 100 + experience x 10', () => {
      const [full] = service.rank({ technologyOrTopic: 'Devops, AWS, GitHub, GCP', clientName: 'Acme Corp' }, [{ ...mockTrainers[4], clientMappings: [{ id: 'm' }] } as any]);
      // rating comes from the feedback average (5.0): 100000 + 10000 + 5000 + 500 + 50
      expect(full.matchScore).toBe(100000 + 100 * 100 + 5000 + 5 * 100 + 5 * 10);
      expect(full.previouslyEmpaneledForClient).toBe(true);
      const [rohan] = service.rank({ technologyOrTopic: 'Devops, AWS, GitHub, GCP' }, [mockTrainers[1] as any]);
      expect(rohan.matchScore).toBe(30000 + 50 * 100 + 0 + 4 * 100 + 12 * 10);
    });

    it('empanelment counts from a client link, an approved requirement or the previous-clients list', () => {
      const req = { technologyOrTopic: 'AWS', clientName: 'Acme Corp' };
      const base = { ...mockTrainers[3], previousClients: [] };
      expect(service.rank(req, [{ ...base, clientMappings: [{ id: 'x' }] } as any])[0].previouslyEmpaneledForClient).toBe(true);
      expect(service.rank(req, [{ ...base, requirementMappings: [{ id: 'x' }] } as any])[0].previouslyEmpaneledForClient).toBe(true);
      expect(service.rank(req, [{ ...base, previousClients: [' acme corp '] } as any])[0].previouslyEmpaneledForClient).toBe(true);
      expect(service.rank(req, [base as any])[0].previouslyEmpaneledForClient).toBe(false);
    });

    it('a requirement without technologies ranks every active trainer (nobody is excluded)', () => {
      expect(service.rank({ technologyOrTopic: null }, mockTrainers as any)).toHaveLength(6);
    });
  });

  describe('storage and determinism', () => {
    it('keeps only the top 10 and replaces the stored rows in one pass (delete, then create)', async () => {
      const many = Array.from({ length: 14 }, (_v, i) => trainer({ id: `t${String(i).padStart(2, '0')}`, firstName: `T${i}`, lastName: 'X', technologies: ['AWS'], experienceYears: i }));
      const t = tx(many);
      const results = await service.calculateAndStoreMatches(t as any, 'req-1');
      expect(results).toHaveLength(10);
      expect(results.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(t.salesCrmRequirementTrainerMatch.deleteMany).toHaveBeenCalledWith({ where: { requirementId: 'req-1' } });
      expect(t.salesCrmRequirementTrainerMatch.createMany.mock.calls[0][0].data).toHaveLength(10);
      const order = [t.salesCrmRequirementTrainerMatch.deleteMany.mock.invocationCallOrder[0], t.salesCrmRequirementTrainerMatch.createMany.mock.invocationCallOrder[0]];
      expect(order[0]).toBeLessThan(order[1]);
    });

    it('a rerun gives the identical result, whatever order the trainers arrive in (ties end on name, then id)', () => {
      const same = ['b', 'a', 'c'].map((id) => trainer({ id, firstName: 'Same', lastName: 'Name', technologies: ['AWS'], experienceYears: 3 }));
      const first = service.rank({ technologyOrTopic: 'AWS' }, same as any);
      const reversed = service.rank({ technologyOrTopic: 'AWS' }, [...same].reverse() as any);
      expect(first.map((m) => m.trainerId)).toEqual(['a', 'b', 'c']);
      expect(reversed).toEqual(first);
    });
  });
});
