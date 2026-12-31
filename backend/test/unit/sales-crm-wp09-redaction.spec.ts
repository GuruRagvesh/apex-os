import { toActivityView, toFollowupView, toLeadDetailView, toLeadView, toNoteView } from '../../src/modules/business/sales-crm/leads/lead-response.mapper';
import { FUNCTION_ACTIONS } from '../../src/modules/business/sales-crm/access/sales-crm-access.constants';
import { admin, crmUser, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

const policy = leadPolicy();
const grant = (userId: string, revokedAt: Date | null = null) => ({ userId, revokedAt });

describe('WP-09 contact redaction (D09-7) and lead views', () => {
  const lead = leadRow({ accessGrants: [] });

  it('shows contact data to Admin, the owner and a former owner', () => {
    for (const viewer of [admin(), crmUser('u1')]) {
      const view = toLeadView(lead, viewer, policy);
      expect(view).toMatchObject({ email: 'asha@acme.test', phone: '+919000000001' });
    }
    const former = toLeadView(leadRow({ accessGrants: [grant('u2')] }), crmUser('u2'), policy);
    expect(former).toMatchObject({ email: 'asha@acme.test', phone: '+919000000001' });
    expect((former.access as any)).toEqual({ canViewContact: true, canEdit: false, isFormerOwner: true, isReadOnly: true, canChangeStage: false, canAddActivity: true, canManageFollowups: true, canAddRequirement: true });
  });

  it('hides email, phone and alternate phone from everyone else in scope (null, never the real value)', () => {
    const other = crmUser('u9', { scope: { level: 'COMPANY', departmentIds: [], teamIds: [] } });
    const view = toLeadView(leadRow({ alternatePhone: '+919000000002' }), other, policy);
    expect(view).toMatchObject({ email: null, phone: null, alternatePhone: null, tags: [] });
    expect(JSON.stringify(view)).not.toContain('asha@acme.test');
    expect(JSON.stringify(view)).not.toContain('9000000001');
    expect((view.access as any).canViewContact).toBe(false);
  });

  it('lets an explicit leads.contact.view grant reveal contact data on in-scope leads (the action widens, owners never need it)', () => {
    const granted = crmUser('u9', { actions: ['leads.contact.view'] });
    expect(toLeadView(lead, granted, policy)).toMatchObject({ email: 'asha@acme.test' });
    // An ordinary owner holds no leads.contact.view and still sees their own lead's contact data.
    expect(toLeadView(lead, crmUser('u1', { actions: ['leads.view'] }), policy)).toMatchObject({ email: 'asha@acme.test' });
  });

  it('does not treat a revoked grant as former-owner access', () => {
    const view = toLeadView(leadRow({ accessGrants: [grant('u2', new Date())] }), crmUser('u2'), policy);
    expect(view.email).toBeNull();
    expect(policy.isFormerOwner(leadRow({ accessGrants: [grant('u2', new Date())] }), crmUser('u2'))).toBe(false);
  });

  it('only the owner and Admin can change the lead; a former owner cannot', () => {
    expect(policy.canMutate(lead, crmUser('u1'))).toBe(true);
    expect(policy.canMutate(lead, admin())).toBe(true);
    expect(policy.canMutate(leadRow({ accessGrants: [grant('u2')] }), crmUser('u2'))).toBe(false);
    expect(policy.canMutate(lead, crmUser('u9', { role: 'MANAGER' }))).toBe(false);
  });

  it('reads tags from the array column and never exposes internal migration columns or the write-only shadow', () => {
    const view = toLeadView(leadRow({ legacyOwnerId: 'old', legacyId: 'x', migrationBatchId: 'b', tags: ['legacy-json'], tagsNext: ['new'] }), crmUser('u1'), policy);
    expect(view.tags).toEqual(['new']);
    for (const key of ['tagsNext', 'legacyOwnerId', 'legacyCreatedById', 'legacyId', 'migrationBatchId', 'accessGrants', 'phones']) expect(view).not.toHaveProperty(key);
  });

  describe('activities, follow-ups and notes', () => {
    const activity = { id: 'a1', comment: 'call asha@acme.test', message: 'm', stageDetails: { phone: '1' }, containsSensitiveData: true, createdById: 'u1', legacyId: 'z' };

    it('redacts flagged activity text for non-owners and keeps it for the owner and Admin', () => {
      expect(toActivityView(activity, lead, crmUser('u9'), policy)).toMatchObject({ comment: '******', message: '******', stageDetails: null });
      expect(toActivityView(activity, lead, crmUser('u1'), policy)).toMatchObject({ comment: 'call asha@acme.test', message: 'm' });
      expect(toActivityView(activity, lead, admin(), policy).comment).toBe('call asha@acme.test');
      expect(toActivityView({ ...activity, containsSensitiveData: false }, lead, crmUser('u9'), policy).comment).toBe('call asha@acme.test');
      expect(toActivityView(activity, lead, crmUser('u1'), policy)).not.toHaveProperty('legacyId');
    });

    it('redacts follow-up text containing contact details unless the viewer owns the lead or created it, and flags overdue', () => {
      const followup = { id: 'f1', status: 'Pending', dueAt: new Date('2026-11-01T00:00:00Z'), note: 'ring 9000000001', nextAction: 'Call', createdById: 'u1' };
      const now = new Date('2026-11-05T00:00:00Z');
      expect(toFollowupView(followup, lead, crmUser('u9'), policy, now)).toMatchObject({ note: '******', nextAction: 'Call', isOverdue: true });
      expect(toFollowupView(followup, lead, crmUser('u1'), policy, now).note).toBe('ring 9000000001');
      expect(toFollowupView({ ...followup, createdById: 'u9' }, lead, crmUser('u9'), policy, now).note).toBe('ring 9000000001');
      expect(toFollowupView({ ...followup, dueAt: null, status: 'Completed' }, lead, admin(), policy, now).isOverdue).toBe(false);
    });

    it('redacts note bodies with contact details for non-owners', () => {
      const note = { id: 'n1', body: 'mail asha@acme.test' };
      expect(toNoteView(note, lead, crmUser('u9'), policy).body).toBe('******');
      expect(toNoteView(note, lead, crmUser('u1'), policy).body).toBe('mail asha@acme.test');
    });
  });

  describe('payment status and deal value in the lead\'s entries', () => {
    const preSales = crmUser('u1', { actions: [...FUNCTION_ACTIONS.PRE_SALES] }); // owns the lead
    const log = [
      { id: 'a1', activityType: 'Deal Updated', comment: 'Deal details updated', message: 'Payment status: Paid' },
      { id: 'a2', activityType: 'Deal Updated', comment: 'Payment status: Partial', message: null },
      { id: 'a3', activityType: 'Email', comment: 'Reminder of 125000', message: 'Now Partial', containsSensitiveData: true, stageDetails: { placeholdersUsed: ['company_name', 'deal_value'] } },
      { id: 'a4', activityType: 'Email', comment: 'Reminder', message: 'Now Partial', containsSensitiveData: true, stageDetails: { placeholdersUsed: ['payment_status'] } },
      { id: 'a5', activityType: 'Call', comment: 'Asked for dates', message: 'Call back', stageDetails: { placeholdersUsed: ['company_name'] } },
    ];
    const detail = (viewer: any) => toLeadDetailView(leadRow({ activities: log, deals: [{ id: 'd1', stage: 'Won', paymentStatus: 'Paid', valueNext: 125000 }] }), viewer, policy) as any;

    it('Pre-Sales gets none of it, even on their own lead, and keeps the rest of the log', () => {
      const view = detail(preSales);
      expect(JSON.stringify(view.activities)).not.toMatch(/Paid|Partial|125000/);
      expect(view.deals[0]).toMatchObject({ stage: 'Won', paymentStatus: null, value: null, access: { canViewMoney: false } });
      expect(view.activities.map((a: any) => a.id)).toEqual(['a1', 'a2', 'a3', 'a4', 'a5']);
      expect(view.activities[0]).toMatchObject({ comment: 'Deal details updated', message: '******' });
      expect(view.activities[4]).toMatchObject(log[4]);
    });

    it.each(['deals.work', 'deals.amount.view'])('%s keeps it', (action) => {
      const view = detail(crmUser('u1', { actions: ['leads.view', action] }));
      expect(view.activities).toMatchObject(log);
      expect(view.deals[0].paymentStatus).toBe('Paid');
    });
  });

  it('builds a detail view with redacted children and phones only for eligible viewers', () => {
    const detail = leadRow({
      activities: [{ id: 'a1', comment: 'x asha@acme.test', containsSensitiveData: true }],
      followups: [{ id: 'f1', status: 'Pending', dueAt: new Date(Date.now() + 1e7), note: null, nextAction: 'Call', createdById: 'u1' }],
      notes: [{ id: 'n1', body: 'plain' }],
      phones: [{ type: 'PRIMARY', normalizedPhone: '+919000000001' }],
    });
    const ownerView: any = toLeadDetailView(detail, crmUser('u1'), policy);
    expect(ownerView.phones).toEqual([{ type: 'PRIMARY', normalizedPhone: '+919000000001' }]);
    expect(ownerView.activities[0].comment).toBe('x asha@acme.test');
    const otherView: any = toLeadDetailView(detail, crmUser('u9'), policy);
    expect(otherView).not.toHaveProperty('phones');
    expect(otherView.activities[0].comment).toBe('******');
    expect(otherView.email).toBeNull();
  });
});
