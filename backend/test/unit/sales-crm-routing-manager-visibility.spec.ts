import { toActivityView, toFollowupView, toLeadDetailView, toLeadView, toNoteView } from '../../src/modules/business/sales-crm/leads/lead-response.mapper';
import { admin, crmUser, leadPolicy, leadRow } from '../helpers/sales-crm-wp09-fixtures';

const policy = leadPolicy();
const dept = (...departmentIds: string[]) => ({ level: 'DEPARTMENT', departmentIds, teamIds: [] });
const manager = (scope: any, extra: Record<string, any> = {}) => crmUser('m1', { role: 'MANAGER', actions: ['leads.view', 'leads.update'], scope, ...extra });
const lead = leadRow({ departmentId: 'd1', alternatePhone: '+919000000002', linkedin: 'in/asha', designation: 'CTO', customFields: { gst: 'X' }, initialNotes: 'call asha@acme.test' });
const sensitiveActivity = { id: 'a1', activityType: 'Call', comment: 'reach on +919000000001', message: 'm', stageDetails: { x: 1 }, containsSensitiveData: true };
const sensitiveFollowup = { id: 'f1', createdById: 'u1', status: 'PENDING', dueAt: null, note: 'mail asha@acme.test', nextAction: 'call +919000000001' };
const sensitiveNote = { id: 'n1', body: 'phone +919000000001' };

describe('Lead visibility: the routing Manager of a lead sees the details hidden from other viewers', () => {
  it('a Manager whose department scope covers the lead sees contact data, tags, custom fields and sensitive text', () => {
    const viewer = manager(dept('d1', 'd2'));
    for (const flags of [{}, { inRecordScope: true, inWriteScope: true }, { inRecordScope: false }]) {
      const view = toLeadView(lead, viewer, policy, {}, flags);
      expect(view).toMatchObject({ email: 'asha@acme.test', phone: '+919000000001', alternatePhone: '+919000000002', linkedin: 'in/asha', tags: ['hot'], designation: 'CTO', customFields: { gst: 'X' } });
      expect((view.access as any).canViewContact).toBe(true);
    }
    expect(toActivityView(sensitiveActivity, lead, viewer, policy)).toMatchObject({ comment: sensitiveActivity.comment, stageDetails: { x: 1 } });
    expect(toFollowupView(sensitiveFollowup, lead, viewer, policy)).toMatchObject({ note: sensitiveFollowup.note, nextAction: sensitiveFollowup.nextAction });
    expect(toNoteView(sensitiveNote, lead, viewer, policy).body).toBe(sensitiveNote.body);
    const detail = toLeadDetailView({ ...lead, phones: [{ type: 'MOBILE', normalizedPhone: '+919000000001' }] }, viewer, policy);
    expect(detail.phones).toEqual([{ type: 'MOBILE', normalizedPhone: '+919000000001' }]);
  });

  it('a Manager with COMPANY scope is the routing Manager of every lead', () => {
    expect(policy.isRoutingManager(lead, manager({ level: 'COMPANY', departmentIds: [], teamIds: [] }))).toBe(true);
  });

  it("a Manager of another department, or one without CRM workspace access, still sees the hidden view", () => {
    for (const viewer of [manager(dept('d2')), manager(dept()), manager({ level: 'TEAM', departmentIds: [], teamIds: ['t1'] }), manager({ level: 'OWN', departmentIds: [], teamIds: [] })]) {
      const view = toLeadView(lead, viewer, policy, {}, { inRecordScope: false });
      expect(view).toMatchObject({ email: null, phone: null, alternatePhone: null, linkedin: null, tags: [], designation: null, customFields: null });
      expect(toActivityView(sensitiveActivity, lead, viewer, policy).comment).not.toBe(sensitiveActivity.comment);
    }
    const noWorkspace = manager(dept('d1'));
    noWorkspace.salesCrmEntitlement.hasWorkspaceAccess = false;
    expect(policy.isRoutingManager(lead, noWorkspace)).toBe(false);
    expect(policy.isRoutingManager(leadRow({ departmentId: null }), manager(dept('d1')))).toBe(false);
  });

  it.each(['EMPLOYEE', 'TEAM_LEAD'])('%s never gains the routing-Manager view, whatever their scope', (role) => {
    for (const scope of [dept('d1'), { level: 'COMPANY', departmentIds: [], teamIds: [] }, { level: 'TEAM', departmentIds: [], teamIds: ['t1'] }]) {
      const viewer = crmUser('e1', { role, scope });
      expect(policy.isRoutingManager(lead, viewer)).toBe(false);
      expect(toLeadView(lead, viewer, policy)).toMatchObject({ email: null, phone: null });
      expect(toActivityView(sensitiveActivity, lead, viewer, policy).comment).not.toBe(sensitiveActivity.comment);
      expect(toNoteView(sensitiveNote, lead, viewer, policy).body).not.toBe(sensitiveNote.body);
    }
  });

  it('Admin keeps the full view on every lead', () => {
    expect(toLeadView(lead, admin(), policy, {}, { inRecordScope: false })).toMatchObject({ email: 'asha@acme.test', customFields: { gst: 'X' } });
    expect(toActivityView(sensitiveActivity, lead, admin(), policy).comment).toBe(sensitiveActivity.comment);
  });
});
