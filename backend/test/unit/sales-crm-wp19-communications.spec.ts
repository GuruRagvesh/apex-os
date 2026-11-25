import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { composer, communicationsKit, emailBody, futureIso } from '../helpers/sales-crm-wp19-fixtures';
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';
import { COMMUNICATION_AUDIT_METADATA_KEYS } from '../../src/modules/business/sales-crm/communications/communication.constants';

const KEY = 'wp19-unit-key-0001';

async function failure(p: Promise<unknown>): Promise<{ status: number; code?: string; body: any }> {
  try { await p; } catch (error: any) {
    if (typeof error?.getStatus !== 'function') throw error;
    return { status: error.getStatus(), code: error.getResponse()?.code, body: error.getResponse() };
  }
  throw new Error('expected the call to fail');
}

describe('WP-19 communications service (log-only)', () => {
  describe('dispatch: happy paths', () => {
    it('owner logs an email: one activity, no "sent" claim, masked destination, allow-listed audit, nothing delivered', async () => {
      const k = communicationsKit();
      const result = await k.service.dispatch('l1', emailBody(), composer(), KEY);
      expect(result).toMatchObject({ status: 'logged_not_sent', label: 'Logged only — not sent', idempotentReplay: false, followup: null });
      expect(result.record).toMatchObject({ channel: 'email', status: 'logged_not_sent', mode: 'LOG_ONLY', subject: 'Workshop dates', destination: { class: 'lead_email', masked: 'a***@a***.test' }, redacted: false });
      expect(k.activities).toHaveLength(1);
      const row = k.activities[0];
      expect(row).toMatchObject({ activityType: 'Email Logged', containsSensitiveData: true, createdById: 'u1', comment: 'Workshop dates' });
      expect(row.stageDetails).toMatchObject({ kind: 'communication', v: 1, status: 'logged_not_sent', provider: 'none', providerRef: null, mode: 'LOG_ONLY', idempotencyKey: KEY, templateId: null });
      expect(JSON.stringify(row.stageDetails)).not.toContain('asha@acme.test');
      expect(JSON.stringify(result)).not.toContain('asha@acme.test');
      expect(JSON.stringify(result)).not.toMatch(/"sent"/);
      const event = k.audit.find((e) => e.eventType === 'lead.communication_logged');
      expect(Object.keys(event.metadata).sort()).toEqual([...COMMUNICATION_AUDIT_METADATA_KEYS].sort());
      expect(JSON.stringify(event.metadata)).not.toMatch(/Workshop|Hello|asha|acme\.test/);
      expect(k.events.deliverAfterCommit).toHaveBeenCalledTimes(1);
    });

    it('admin who is not the owner may log; WhatsApp uses a phone reference and has no subject', async () => {
      const k = communicationsKit({ lead: { ownerId: 'someone-else' } });
      const result = await k.service.dispatch('l1', { channel: 'whatsapp', destinationRef: 'lead.phones:ph1', body: 'Quick reminder about tomorrow.', confirm: true }, admin('a1'), KEY);
      expect(result.record).toMatchObject({ channel: 'whatsapp', subject: null, destination: { class: 'lead_phone_entry', masked: '******0009' } });
      expect(k.activities[0].activityType).toBe('WhatsApp Logged');
    });

    it('Teams stores internal recipient ids only and validates them', async () => {
      const k = communicationsKit();
      const recipients = [{ type: 'user' as const, id: 'active-u2' }, { type: 'team' as const, id: 'active-t1' }, { type: 'department' as const, id: 'active-d1' }];
      const result = await k.service.dispatch('l1', { channel: 'teams', recipients, body: 'Please pick this lead up.', confirm: true }, composer(), KEY);
      expect(k.activities[0].stageDetails).toMatchObject({ channel: 'teams', destination: { class: 'internal_recipients', ref: null, masked: null }, recipients });
      expect(result.record.recipients).toEqual(recipients);
      const bad = await failure(communicationsKit().service.dispatch('l1', { channel: 'teams', recipients: [{ type: 'user', id: 'active-u2' }, { type: 'team', id: 'gone-t9' }], body: 'x', confirm: true }, composer(), KEY));
      expect(bad).toMatchObject({ status: 400, code: 'SALES_CRM_COMMUNICATION_DESTINATION_INVALID', body: { positions: [1] } });
      const dup = await failure(communicationsKit().service.dispatch('l1', { channel: 'teams', recipients: [{ type: 'user', id: 'active-u2' }, { type: 'user', id: 'active-u2' }], body: 'x', confirm: true }, composer(), KEY));
      expect(dup.body.positions).toEqual([1]);
    });

    it('optional follow-up is created in the same transaction and linked from the record', async () => {
      const k = communicationsKit();
      const result = await k.service.dispatch('l1', emailBody({ followup: { dueAt: futureIso(), nextAction: 'Call back about dates' } }), composer(), KEY);
      expect(k.followups).toHaveLength(1);
      expect(result.followup).toMatchObject({ id: 'fu1', nextAction: 'Call back about dates', type: 'Follow-up' });
      expect(k.activities[0].stageDetails.followupId).toBe('fu1');
      expect(k.audit.map((e) => e.eventType)).toEqual(['followup.created', 'lead.communication_logged']);
      expect(k.tx.lead.update).toHaveBeenCalledWith(expect.objectContaining({ data: { nextFollowUpAt: null } }));
    });
  });

  describe('dispatch: refusals write nothing', () => {
    it('requires X-Idempotency-Key, validates its shape, and needs confirm === true', async () => {
      const k = communicationsKit();
      expect(await failure(k.service.dispatch('l1', emailBody(), composer(), undefined))).toMatchObject({ status: 400, code: 'SALES_CRM_IDEMPOTENCY_KEY_REQUIRED' });
      expect((await failure(k.service.dispatch('l1', emailBody(), composer(), 'short'))).status).toBe(400);
      expect(await failure(k.service.dispatch('l1', emailBody({ confirm: false }), composer(), KEY))).toMatchObject({ status: 400, code: 'SALES_CRM_COMMUNICATION_CONFIRM_REQUIRED' });
      expect(k.activities).toHaveLength(0);
      expect(k.keys).toHaveLength(0);
    });

    it('DISABLED: 409, nothing written, key not claimed', async () => {
      const k = communicationsKit({ mode: 'DISABLED' });
      expect(await failure(k.service.dispatch('l1', emailBody(), composer(), KEY))).toMatchObject({ status: 409, code: 'SALES_CRM_COMMUNICATION_DISABLED' });
      expect(k.prisma.$transaction).not.toHaveBeenCalled();
      expect(k.keys).toHaveLength(0);
    });

    it('rejects unsafe or malformed content with controlled codes, keys only', async () => {
      const k = communicationsKit();
      expect((await failure(k.service.dispatch('l1', emailBody({ body: '<script>x</script>' }), composer(), KEY))).code).toBe('SALES_CRM_TEMPLATE_CONTENT_REJECTED');
      expect((await failure(k.service.dispatch('l1', emailBody({ body: 'see javascript:alert(1)' }), composer(), KEY))).code).toBe('SALES_CRM_TEMPLATE_CONTENT_REJECTED');
      expect((await failure(k.service.dispatch('l1', emailBody({ subject: 'two\nlines' }), composer(), KEY))).code).toBe('SALES_CRM_TEMPLATE_CONTENT_REJECTED');
      expect((await failure(k.service.dispatch('l1', emailBody({ subject: '' }), composer(), KEY))).code).toBe('SALES_CRM_SETTINGS_INVALID');
      expect((await failure(k.service.dispatch('l1', { channel: 'whatsapp', destinationRef: 'lead.phone', subject: 'No', body: 'x', confirm: true }, composer(), KEY))).code).toBe('SALES_CRM_SETTINGS_INVALID');
      expect((await failure(k.service.dispatch('l1', { channel: 'whatsapp', destinationRef: 'lead.phone', body: 'x'.repeat(4097), confirm: true }, composer(), KEY))).code).toBe('SALES_CRM_SETTINGS_INVALID');
      expect(await failure(k.service.dispatch('l1', emailBody({ body: 'Hi {{nope}}' }), composer(), KEY))).toMatchObject({ code: 'SALES_CRM_TEMPLATE_PLACEHOLDER_UNKNOWN', body: { keys: ['nope'] } });
      expect((await failure(k.service.dispatch('l1', emailBody({ body: 'Hi {{email' }), composer(), KEY))).code).toBe('SALES_CRM_TEMPLATE_CONTENT_REJECTED');
      // D-19.11 / slice 1: no record is stored with an unrendered placeholder, including meeting_link.
      const unresolved = await failure(k.service.dispatch('l1', emailBody({ body: 'Join {{meeting_link}} {{email}}' }), composer(), KEY));
      expect(unresolved).toMatchObject({ status: 400, code: 'SALES_CRM_COMMUNICATION_PLACEHOLDER_UNRESOLVED', body: { keys: ['meeting_link', 'email'] } });
      expect(JSON.stringify(unresolved.body)).not.toContain('asha@acme.test');
      expect(k.activities).toHaveLength(0);
    });

    it('rejects destinations that do not fit the channel, and a follow-up in the past', async () => {
      const k = communicationsKit();
      expect((await failure(k.service.dispatch('l1', emailBody({ destinationRef: 'lead.phone' }), composer(), KEY))).code).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
      expect((await failure(k.service.dispatch('l1', emailBody({ recipients: [{ type: 'user', id: 'active-u2' }] }), composer(), KEY))).code).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
      expect((await failure(k.service.dispatch('l1', { channel: 'teams', destinationRef: 'lead.email', recipients: [{ type: 'user', id: 'active-u2' }], body: 'x', confirm: true }, composer(), KEY))).code).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
      expect((await failure(k.service.dispatch('l1', { channel: 'whatsapp', destinationRef: 'lead.phones:not-this-lead', body: 'x', confirm: true }, composer(), KEY))).code).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
      expect((await failure(communicationsKit({ lead: { email: null } }).service.dispatch('l1', emailBody(), composer(), KEY))).code).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
      expect((await failure(k.service.dispatch('l1', emailBody({ followup: { dueAt: new Date(Date.now() - 1000).toISOString(), nextAction: 'x' } }), composer(), KEY))).status).toBe(400);
      expect(k.activities).toHaveLength(0);
    });
  });

  describe('dispatch: relationship and scope', () => {
    it('a non-owner without Admin gets the established write-denied response (403) before anything is written', async () => {
      const k = communicationsKit({ lead: { ownerId: 'u2' } });
      expect((await failure(k.service.dispatch('l1', emailBody(), composer('u1'), KEY))).status).toBe(403);
      expect(k.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('a former owner with a live read grant cannot log (403), even though they can read the lead', async () => {
      const k = communicationsKit({ lead: { ownerId: 'u2', accessGrants: [{ userId: 'u1', revokedAt: null }] } });
      expect((await failure(k.service.dispatch('l1', emailBody(), composer('u1'), KEY))).status).toBe(403);
      expect(k.activities).toHaveLength(0);
    });

    it('archived or out-of-scope leads keep the established 404/403 from findAccessibleLead', async () => {
      const k = communicationsKit();
      k.access.findAccessibleLead.mockRejectedValueOnce(new NotFoundException('Lead not found'));
      expect((await failure(k.service.dispatch('l1', emailBody(), composer(), KEY))).status).toBe(404);
      k.access.findAccessibleLead.mockRejectedValueOnce(new ForbiddenException('Former-owner access is read-only'));
      expect((await failure(k.service.dispatch('l1', emailBody(), composer(), KEY))).status).toBe(403);
      expect(k.access.findAccessibleLead).toHaveBeenCalledWith('l1', expect.anything(), expect.anything(), 'write');
    });

    it('rechecks inside the transaction: ownership moved, lead archived, access revoked or account deactivated -> rollback', async () => {
      const moved = communicationsKit({ lockedOwnerId: 'u2' });
      expect((await failure(moved.service.dispatch('l1', emailBody(), composer(), KEY))).status).toBe(403);
      const archived = communicationsKit({ lockedDeleted: true });
      expect((await failure(archived.service.dispatch('l1', emailBody(), composer(), KEY))).status).toBe(404);
      const revoked = communicationsKit({ entitlementActions: ['leads.view'] });
      expect(await failure(revoked.service.dispatch('l1', emailBody(), composer(), KEY))).toMatchObject({ status: 403, code: 'SALES_CRM_ACTION_REQUIRED' });
      const inactive = communicationsKit({ actorActive: false });
      expect((await failure(inactive.service.dispatch('l1', emailBody(), composer(), KEY))).status).toBe(403);
      for (const k of [moved, archived, revoked, inactive]) {
        expect(k.activities).toHaveLength(0);
        expect(k.keys).toHaveLength(0);
        expect(k.audit).toHaveLength(0);
      }
      expect(revoked.authz.load).toHaveBeenCalledWith(expect.anything(), 'u1');
    });
  });

  describe('idempotency', () => {
    it('exact replay returns the first record with 200 semantics and writes nothing new', async () => {
      const k = communicationsKit();
      const body = emailBody({ followup: { dueAt: futureIso(), nextAction: 'Call back' } });
      const first = await k.service.dispatch('l1', body, composer(), KEY);
      const again = await k.service.dispatch('l1', { ...body }, composer(), KEY);
      expect(again.idempotentReplay).toBe(true);
      expect(again.record.id).toBe(first.record.id);
      expect(again.followup?.id).toBe(first.followup?.id);
      expect(k.activities).toHaveLength(1);
      expect(k.followups).toHaveLength(1);
      expect(k.audit.filter((e) => e.eventType === 'lead.communication_logged')).toHaveLength(1);
    });

    it('same key with different content is 409 SALES_CRM_IDEMPOTENCY_CONFLICT and writes nothing', async () => {
      const k = communicationsKit();
      await k.service.dispatch('l1', emailBody(), composer(), KEY);
      expect(await failure(k.service.dispatch('l1', emailBody({ body: 'Different text' }), composer(), KEY))).toMatchObject({ status: 409, code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' });
      expect(k.activities).toHaveLength(1);
    });

    it('keys are scoped per lead and actor: another actor with the same client key creates its own record', async () => {
      const k = communicationsKit();
      await k.service.dispatch('l1', emailBody(), composer('u1'), KEY);
      await k.service.dispatch('l1', emailBody(), admin('a1'), KEY);
      expect(k.keys.map((r) => r.key)).toEqual([`lead-communication:l1:u1:${KEY}`, `lead-communication:l1:a1:${KEY}`]);
      expect(k.activities).toHaveLength(2);
    });

    it('a failure inside the transaction (audit write) rolls back the key, the activity and the follow-up; a retry succeeds', async () => {
      const k = communicationsKit();
      k.events.record.mockImplementation(async (_tx: any, input: any) => { if (input.eventType === 'lead.communication_logged') throw new Error('audit store unavailable'); k.audit.push(input); return []; });
      await expect(k.service.dispatch('l1', emailBody({ followup: { dueAt: futureIso(), nextAction: 'x' } }), composer(), KEY)).rejects.toThrow('audit store unavailable');
      expect(k.keys).toHaveLength(0);
      expect(k.activities).toHaveLength(0);
      expect(k.followups).toHaveLength(0);
      expect(k.events.deliverAfterCommit).not.toHaveBeenCalled();
      k.events.record.mockImplementation(async (_tx: any, input: any) => { k.audit.push(input); return []; });
      const retry = await k.service.dispatch('l1', emailBody({ followup: { dueAt: futureIso(), nextAction: 'x' } }), composer(), KEY);
      expect(retry.idempotentReplay).toBe(false);
      expect(k.activities).toHaveLength(1);
    });
  });

  describe('history, detail, context, status', () => {
    it('history and detail redact for a viewer who is neither owner nor admin; destination class only', async () => {
      const k = communicationsKit();
      const logged = await k.service.dispatch('l1', emailBody(), composer(), KEY);
      const viewer = crmUser('u7', { actions: ['leads.view'] });
      const page = await k.service.history('l1', viewer, {});
      expect(page.items[0]).toMatchObject({ id: logged.record.id, redacted: true, subject: null, body: null, destination: { class: 'lead_email', masked: null }, status: 'logged_not_sent' });
      expect(k.access.findAccessibleLead).toHaveBeenLastCalledWith('l1', viewer, expect.anything(), 'read');
      const mine = await k.service.detail('l1', logged.record.id, composer());
      expect(mine.record).toMatchObject({ redacted: false, subject: 'Workshop dates' });
      k.prisma.leadActivity.findFirst.mockResolvedValueOnce(null);
      expect((await failure(k.service.detail('l1', 'act-other-lead', composer()))).status).toBe(404);
    });

    it('history filters to the three communication types and the communication marker', async () => {
      const k = communicationsKit();
      await k.service.history('l1', composer(), { channel: 'whatsapp', limit: 5 });
      const where = k.prisma.leadActivity.findMany.mock.calls[0][0].where;
      expect(where).toMatchObject({ leadId: 'l1', activityType: 'WhatsApp Logged', stageDetails: { path: ['kind'], equals: 'communication' } });
      expect(k.prisma.leadActivity.findMany.mock.calls[0][0].take).toBe(6);
    });

    it('context requires the write relationship and returns masked destinations only', async () => {
      const k = communicationsKit();
      const context: any = await k.service.context('l1', composer());
      expect(context).toMatchObject({ mode: 'LOG_ONLY', canDispatch: true, statusLabel: 'Logged only — not sent' });
      expect(JSON.stringify(context)).not.toMatch(/asha@acme\.test|919000000009|\+919000000001/);
      expect((await failure(communicationsKit({ lead: { ownerId: 'u2' } }).service.context('l1', composer('u1')))).status).toBe(403);
      expect((await communicationsKit({ mode: 'DISABLED' }).service.context('l1', composer())).canDispatch).toBe(false);
    });

    it('status exposes the mode only: no configuration names, values, hosts or credential state', () => {
      const k = communicationsKit();
      const status = k.service.status();
      expect(status).toMatchObject({ mode: 'LOG_ONLY', liveDeliveryAvailable: false });
      expect(status.channels.map((c) => c.channel)).toEqual(['email', 'whatsapp', 'teams']);
      expect(JSON.stringify(status)).not.toMatch(/SALES_CRM_COMMS_MODE|MICROSOFT|RESEND|SMTP|WHATSAPP_|VAPID|https?:|graph\.|webhook|token|secret/i);
    });
  });
});
