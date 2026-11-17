import { BadRequestException } from '@nestjs/common';
import { PolicyCenterService } from '../../src/modules/platform/settings/policy-center.service';
import { POLICY_CENTER_CATALOG } from '../../src/modules/platform/settings/policy-center.catalog';
import { REFINED_POLICY_CLAUSES } from '../../src/modules/platform/settings/refined-policy-clauses';

describe('PolicyCenterService', () => {
  const findMany = jest.fn();
  const upsert = jest.fn();
  const revisionFindMany = jest.fn();
  const revisionFindFirst = jest.fn();
  const revisionCreate = jest.fn();
  const revisionUpdate = jest.fn();
  const revisionDelete = jest.fn();
  const revisionUpdateMany = jest.fn();
  const revisionFindUniqueOrThrow = jest.fn();
  const log = jest.fn();
  const settings = { get: jest.fn(), getWorkdayPolicy: jest.fn(), getSlaHours: jest.fn(), getReviewSlaHours: jest.fn(), getActiveLeavePolicies: jest.fn(), getLeaveQuotas: jest.fn() };
  const policyVersions = { listVersions: jest.fn(), createNextVersion: jest.fn(), updateDraft: jest.fn(), approve: jest.fn(), activate: jest.fn() };
  const service = new PolicyCenterService(
    { policyAcknowledgement: { findMany, upsert }, policyDocumentRevision: { findMany: revisionFindMany, findFirst: revisionFindFirst, create: revisionCreate, update: revisionUpdate, delete: revisionDelete, updateMany: revisionUpdateMany, findUniqueOrThrow: revisionFindUniqueOrThrow } } as any,
    { log } as any,
    settings as any,
    policyVersions as any,
  );

  beforeEach(() => {
    jest.clearAllMocks(); revisionFindMany.mockResolvedValue([]); revisionFindFirst.mockResolvedValue(null);
    settings.getActiveLeavePolicies.mockResolvedValue({ leaveAuthorityEnabled: false, policies: [] });
  });

  it('publishes the complete employee-safe policy catalogue with acknowledgement status', async () => {
    findMany.mockResolvedValue([{ policyKey: 'policy-01-01', policyVersion: 1, acknowledgedAt: new Date('2026-11-05'), viewedAt: new Date('2026-11-05') }]);

    const result = await service.getForUser('user-1');

    expect(result.sections).toHaveLength(6);
    expect(result.sections.flatMap((section) => section.items)).toHaveLength(32);
    expect(result.summary.total).toBe(31);
    expect(result.summary.awaitingPublication).toBe(1);
    expect(result.summary.linkedTopics).toBe(5);
    expect(result.summary.acknowledged).toBe(1);
    expect(result.sections[0].items[0].acknowledgement?.acknowledgedAt).toBeTruthy();
    expect(result.sections[0].items[0]).not.toHaveProperty('sourceIds');
    const conduct = result.sections[3].items[0];
    expect(conduct.title).toBe('Code of Conduct');
    expect(conduct.version).toBe(2);
    expect(conduct.documentSections).toHaveLength(11);
    expect(conduct.documentSections?.find((section) => section.number === '7')?.parts.some((part) => part.title.includes('No Retaliation'))).toBe(true);
    expect(result.sections[3].items.map((policy) => policy.title)).toEqual(['Code of Conduct', 'Respectful workplace & POSH', 'Public reviews & manual reporting']);
    expect(result.sections[3].items[2].documentSections?.[0].parts[0].text).toContain('must not monitor private social-media accounts');
    expect(result).not.toHaveProperty('systemPolicies');
  });

  it('retains a one-to-one mapping for every refined company-policy topic', () => {
    const expected = [
      ...Array.from({ length: 6 }, (_, index) => `1.${index + 1}`),
      ...Array.from({ length: 8 }, (_, index) => `2.${index + 1}`),
      ...Array.from({ length: 3 }, (_, index) => `3.${index + 1}`),
      ...Array.from({ length: 7 }, (_, index) => `4.${index + 1}`),
      ...Array.from({ length: 7 }, (_, index) => `5.${index + 1}`),
      ...Array.from({ length: 7 }, (_, index) => `6.${index + 1}`),
      ...Array.from({ length: 7 }, (_, index) => `7.${index + 1}`),
      ...Array.from({ length: 8 }, (_, index) => `8.${index + 1}`),
      ...Array.from({ length: 7 }, (_, index) => `9.${index + 1}`),
    ];
    const mapped = POLICY_CENTER_CATALOG.flatMap((section) => section.items.flatMap((policy) => policy.sourceIds));
    expect(mapped).toHaveLength(60);
    expect(new Set(mapped).size).toBe(60);
    expect([...mapped].sort()).toEqual([...expected].sort());
    expect(Object.keys(REFINED_POLICY_CLAUSES).sort()).toEqual([...expected].sort());
    for (const policy of POLICY_CENTER_CATALOG.flatMap((section) => section.items)) {
      if (policy.state !== 'PUBLISHED' || policy.code === '04.01') continue;
      expect(policy.documentSections).toHaveLength(policy.sourceIds.length);
      policy.sourceIds.forEach((id, index) => {
        expect(policy.documentSections?.[index]).toMatchObject({
          title: REFINED_POLICY_CLAUSES[id].title,
          parts: [{ text: REFINED_POLICY_CLAUSES[id].text }],
        });
      });
    }
  });

  it('records an acknowledgement against the current published policy version only', async () => {
    upsert.mockResolvedValue({ policyKey: 'policy-01-01', policyVersion: 1, acknowledgedAt: new Date(), viewedAt: new Date() });

    await service.acknowledge('user-1', 'policy-01-01', 1);

    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_policyKey_policyVersion: { userId: 'user-1', policyKey: 'policy-01-01', policyVersion: 1 } },
      update: { viewedAt: expect.any(Date) },
    }));
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: 'POLICY_ACKNOWLEDGED' }));
  });

  it('does not let a user acknowledge a policy awaiting legal publication', async () => {
    await expect(service.acknowledge('user-1', 'policy-04-04', 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('requires the full Code version and prevents separate acknowledgement of a linked conduct topic', async () => {
    await expect(service.acknowledge('user-1', 'policy-04-01', 1)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.acknowledge('user-1', 'policy-04-02', 1)).rejects.toBeInstanceOf(BadRequestException);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('allows HR to draft a company policy but refuses a system policy', async () => {
    revisionCreate.mockImplementation(async ({ data }) => ({ id: 'draft-1', status: 'DRAFT', ...data }));
    const hr = { id: 'hr-1', role: { name: 'EMPLOYEE' }, isHR: true };
    const input = { domain: 'COMPANY', title: 'Joining', summary: 'Joining rules', guidance: 'Follow the joining process', owner: 'HR', content: { rules: ['Rule'], process: ['Step'], examples: [] } };
    const draft = await service.saveDraft(hr, 'policy-01-01', input);
    expect(draft.version).toBe(2);
    await expect(service.saveDraft(hr, 'system-leave', { ...input, domain: 'SYSTEM', content: { body: 'System rule' } })).rejects.toThrow('cannot edit');
  });

  it('lets an authorized editor create and publish an additional company policy', async () => {
    const key = 'company-custom-12345678-1234-1234-1234-123456789abc';
    const admin = { id: 'admin-1', role: { name: 'ADMIN' } };
    const input = { domain: 'COMPANY', title: 'New policy', summary: 'Approved guidance', guidance: 'Read this policy', owner: 'HR', content: { rules: ['Follow this rule'], process: [], examples: [] } };
    revisionCreate.mockImplementation(async ({ data }) => ({ id: 'draft-custom', status: 'DRAFT', ...data }));
    const draft = await service.saveDraft(admin, key, input);
    expect(draft.key).toBe(key);
    revisionFindFirst.mockResolvedValue({ id: 'draft-custom', policyKey: key, domain: 'COMPANY', version: draft.version, status: 'DRAFT', content: input.content });
    revisionUpdateMany.mockResolvedValue({ count: 1 });
    revisionFindUniqueOrThrow.mockResolvedValue({ id: 'draft-custom', policyKey: key, domain: 'COMPANY', version: draft.version, status: 'PUBLISHED', content: input.content });
    const tomorrow = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    expect((await service.publishDraft(admin, key, { effectiveFrom: tomorrow })).status).toBe('PUBLISHED');
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: 'POLICY_PUBLISHED' }));
  });

  it('shows published additional company policies to employees without source labels', async () => {
    const key = 'company-custom-12345678-1234-1234-1234-123456789abc';
    findMany.mockResolvedValue([]);
    revisionFindMany.mockResolvedValue([{ id: 'rev-custom', policyKey: key, domain: 'COMPANY', status: 'PUBLISHED', version: 2, title: 'Custom guidance', summary: 'Summary', guidance: 'Read it', owner: 'HR', content: { rules: ['Rule'], process: [], examples: [] } }]);
    const result = await service.getForUser('user-1');
    expect(result.sections.at(-1)?.title).toBe('Additional company policies');
    expect(result.sections.at(-1)?.items[0]).toMatchObject({ key, title: 'Custom guidance', acknowledgement: null });
    expect(result.summary.total).toBe(32);
  });

  it('archives only additional company policies and keeps the supplied library', async () => {
    const key = 'company-custom-12345678-1234-1234-1234-123456789abc';
    const admin = { id: 'admin-1', role: { name: 'ADMIN' } };
    await expect(service.archiveCompanyPolicy(admin, 'policy-01-01')).rejects.toThrow('cannot be archived');
    const published = { id: 'custom-live', policyKey: key, domain: 'COMPANY', status: 'PUBLISHED', version: 2, title: 'Custom', summary: 'Summary', guidance: 'Read', owner: 'HR', content: { rules: ['Rule'], process: [], examples: [] } };
    revisionFindFirst.mockImplementation(async ({ where }) => where.status?.in ? published : where.status === 'DRAFT' ? null : published);
    revisionCreate.mockImplementation(async ({ data }) => ({ id: 'custom-archive', ...data }));
    expect((await service.archiveCompanyPolicy(admin, key)).status).toBe('ARCHIVED');
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: 'POLICY_ARCHIVED' }));
  });

  it('discards an unpublished additional policy draft', async () => {
    const key = 'company-custom-12345678-1234-1234-1234-123456789abc';
    revisionFindFirst.mockResolvedValue({ id: 'draft-custom', policyKey: key, domain: 'COMPANY', version: 2, status: 'DRAFT' });
    await expect(service.discardCompanyDraft({ id: 'hr-1', isHR: true }, key)).resolves.toEqual({ discarded: true });
    expect(revisionDelete).toHaveBeenCalledWith({ where: { id: 'draft-custom' } });
  });

  it('keeps legacy system revisions out of company policy administration', async () => {
    revisionFindMany.mockResolvedValue([]);
    const result = await service.getAdministration({ id: 'admin-1', role: { name: 'ADMIN' } });
    expect(result.system).toEqual([]);
    expect(revisionFindMany).toHaveBeenCalledWith({ where: { domain: 'COMPANY' }, orderBy: { version: 'desc' } });
  });

  it('publishes a valid System Policy draft for the live effective-date resolver', async () => {
    const superAdmin = { id: 'super-1', role: { name: 'SUPER_ADMIN' } };
    const content = { body: 'Ticket targets', config: { execution: { URGENT: 3, HIGH: 6, MEDIUM: 12, LOW: 36 }, review: { URGENT: 1, HIGH: 2, MEDIUM: 6, LOW: 12 } } };
    revisionCreate.mockImplementation(async ({ data }) => ({ id: 'system-draft', status: 'DRAFT', ...data }));
    const draft = await service.saveDraft(superAdmin, 'system-service-levels', { domain: 'SYSTEM', title: 'Service levels', summary: 'Targets', guidance: 'Review before changing', owner: 'Operations', content });
    expect(draft.content.config.execution.URGENT).toBe(3);
    revisionFindFirst.mockResolvedValue({ id: 'system-draft', policyKey: 'system-service-levels', domain: 'SYSTEM', status: 'DRAFT', version: draft.version, content });
    revisionUpdateMany.mockResolvedValue({ count: 1 });
    revisionFindUniqueOrThrow.mockResolvedValue({ id: 'system-draft', policyKey: 'system-service-levels', domain: 'SYSTEM', status: 'PUBLISHED', version: draft.version, content });
    const tomorrow = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    expect((await service.publishDraft(superAdmin, 'system-service-levels', { effectiveFrom: tomorrow })).status).toBe('PUBLISHED');
  });

  it('creates a governed leave version through the existing approval lifecycle', async () => {
    const superAdmin = { id: 'super-1', role: { name: 'SUPER_ADMIN' } };
    policyVersions.listVersions.mockResolvedValue([{ id: 'leave-current', policyKey: 'standard-leave', status: 'ACTIVE', version: 1 }]);
    policyVersions.createNextVersion.mockResolvedValue({ id: 'leave-draft', policyKey: 'standard-leave', version: 2, status: 'DRAFT' });
    const effectiveFrom = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const values = {
      name: 'Standard leave', totalPaidLeaves: 14, standardLeaveMinimumNoticeDays: 1, compOffExpiryDays: 30,
      lwpAfterBalanceExhausted: true, approvedLeavePriorityOverAbsent: true,
      weeklyOffExcluded: true, holidaysExcluded: true,
      firstHalfInEarliest: '09:30', firstHalfInLatest: '10:30', firstHalfRequiredPresenceMinutes: 240,
      secondHalfInEarliest: '14:00', secondHalfInLatest: '14:30', secondHalfOutTime: '18:30',
    };
    expect((await service.createLeaveAuthorityDraft(superAdmin, 'leave-current', { effectiveFrom, values })).status).toBe('DRAFT');
    expect(policyVersions.createNextVersion).toHaveBeenCalledWith('LEAVE_POLICY', 'leave-current', values, { userId: 'super-1', role: 'SUPER_ADMIN' }, expect.any(Date));
    await expect(service.createLeaveAuthorityDraft(superAdmin, 'leave-current', { effectiveFrom, values: { ...values, casualLeaveAllocation: 20 } })).rejects.toThrow('Unknown leave policy field');
    await expect(service.createLeaveAuthorityDraft(superAdmin, 'leave-current', { effectiveFrom, values: { ...values, firstHalfInLatest: '08:00' } })).rejects.toThrow('chronological');
  });

  it('requires Super Admin access for governed leave activation', async () => {
    await expect(service.activateLeaveAuthorityDraft({ id: 'admin-1', role: { name: 'ADMIN' } }, 'leave-draft')).rejects.toThrow('Super Admin');
    expect(policyVersions.activate).not.toHaveBeenCalled();
  });

  it('keeps a future published version out of the employee reader until its effective date', async () => {
    findMany.mockResolvedValue([]);
    revisionFindMany.mockResolvedValue([]);
    const result = await service.getForUser('user-1');
    expect(result.sections[3].items[0].version).toBe(2);
    expect(result.sections[3].items[0].title).toBe('Code of Conduct');
    expect(revisionFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ domain: 'COMPANY', effectiveFrom: expect.any(Object) }) }));
  });

  it('shows a published company revision and requires acknowledgement of that exact version', async () => {
    findMany.mockResolvedValue([{ policyKey: 'policy-04-01', policyVersion: 2, acknowledgedAt: new Date(), viewedAt: new Date() }]);
    const revision = { id: 'rev-3', policyKey: 'policy-04-01', domain: 'COMPANY', version: 3, status: 'PUBLISHED', title: 'Code of Conduct', summary: 'Updated conduct', guidance: 'Read this version', owner: 'People Operations', content: { documentSections: [{ number: '0', title: 'Introduction', parts: [{ number: '', title: '', text: 'New text' }] }] } };
    revisionFindMany.mockResolvedValue([revision]);
    revisionFindFirst.mockResolvedValue(revision);
    const result = await service.getForUser('user-1');
    const conduct = result.sections[3].items[0];
    expect(conduct.version).toBe(3);
    expect(conduct.acknowledgement).toBeNull();
    expect(conduct.documentSections?.[0].parts[0].text).toBe('New text');
    await expect(service.acknowledge('user-1', 'policy-04-01', 2)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('prevents publication of the held POSH entry', async () => {
    revisionFindFirst.mockResolvedValue({ id: 'posh-draft', policyKey: 'policy-04-04', domain: 'COMPANY', version: 2, status: 'DRAFT' });
    await expect(service.publishDraft({ id: 'admin-1', role: { name: 'ADMIN' } }, 'policy-04-04', { effectiveFrom: '2026-11-05' })).rejects.toThrow('formal authorization');
    expect(revisionUpdateMany).not.toHaveBeenCalled();
  });

  it('rejects a malformed System Policy draft before publication', async () => {
    const superAdmin = { id: 'super-1', role: { name: 'SUPER_ADMIN' } };
    const draft = { id: 'system-draft', policyKey: 'system-leave', domain: 'SYSTEM', version: 2, status: 'DRAFT', title: 'Leave rules', summary: 'Summary', guidance: 'Guidance', owner: 'HR', content: { body: 'Approved system policy text' } };
    revisionFindFirst.mockResolvedValue(draft);
    await expect(service.publishDraft(superAdmin, 'system-leave', { effectiveFrom: '2026-11-05' })).rejects.toThrow('Rule settings');
    expect(revisionUpdateMany).not.toHaveBeenCalled();
  });

  it('does not allow acknowledgement of live System Policy configuration', async () => {
    await expect(service.acknowledge('user-1', 'system-leave', 1)).rejects.toThrow('do not require acknowledgement');
    expect(upsert).not.toHaveBeenCalled();
  });
});
