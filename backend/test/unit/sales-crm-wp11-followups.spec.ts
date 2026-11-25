import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { istDate } from '../../src/modules/business/sales-crm/followups/followup-time';
import { admin, crmUser } from '../helpers/sales-crm-wp09-fixtures';
import { buildFollowups, followupRow } from '../helpers/sales-crm-wp11-fixtures';

const owner = crmUser('u1');
const colleague = crmUser('u9', { role: 'MANAGER' });
const inFuture = (ms = 86_400_000) => new Date(Date.now() + ms).toISOString();
const day = (offsetDays: number) => istDate(new Date(Date.now() + offsetDays * 86_400_000));

describe('WP-11 follow-ups: create (route 2)', () => {
  it('keeps the legacy body (followupDate + followupTime), writes dueAt and runs inside the lead lock', async () => {
    const ctx = buildFollowups();
    await ctx.service.create('l1', { type: 'Call', note: 'ring', followupDate: day(2), followupTime: '10:30' }, owner);
    const params = ctx.lifecycle.processLifecycle.mock.calls[0][1];
    expect(params).toMatchObject({ leadId: 'l1', type: 'Call', note: 'ring', source: 'MANUAL', activityType: 'Follow-up Added', omitLegacyTime: false, dueAtValidated: true });
    expect(istDate(params.dueAt)).toBe(day(2));
    expect(ctx.order.slice(0, 3)).toEqual(['tx:begin', 'lock:lead', 'lifecycle:MANUAL']);
    expect(ctx.events.deliverAfterCommit).toHaveBeenCalledWith([{ userId: 'n1' }]);
    expect(ctx.order.indexOf('tx:commit')).toBeLessThan(ctx.order.indexOf('deliver'));
  });

  it('defaults the type to General and keeps followupTime empty for a date-only legacy body', async () => {
    const ctx = buildFollowups();
    await ctx.service.create('l1', { followupDate: day(3) }, owner);
    expect(ctx.lifecycle.processLifecycle.mock.calls[0][1]).toMatchObject({ type: 'General', omitLegacyTime: true, nextAction: undefined });
  });

  it('accepts a date-only body for today but not for an earlier day', async () => {
    await expect(buildFollowups().service.create('l1', { followupDate: day(0) }, owner)).resolves.toBeDefined();
    await expect(buildFollowups().service.create('l1', { followupDate: day(-1) }, owner)).rejects.toThrow('must not be in the past');
  });

  it('accepts the source body (dueAt) and rejects a past instant', async () => {
    const ctx = buildFollowups();
    await ctx.service.create('l1', { type: 'Meeting', nextAction: ' Demo ', dueAt: inFuture() }, owner);
    expect(ctx.lifecycle.processLifecycle.mock.calls[0][1]).toMatchObject({ type: 'Meeting', nextAction: 'Demo', omitLegacyTime: false });
    await expect(buildFollowups().service.create('l1', { dueAt: inFuture(-60_000) }, owner)).rejects.toThrow('must be in the future');
  });

  it('rejects a body with both forms, neither form, a time without a date, a past time today, or an impossible date', async () => {
    const svc = () => buildFollowups().service;
    await expect(svc().create('l1', { dueAt: inFuture(), followupDate: day(2) }, owner)).rejects.toThrow('not both');
    await expect(svc().create('l1', {}, owner)).rejects.toThrow('followupDate is required');
    await expect(svc().create('l1', { followupTime: '10:00' }, owner)).rejects.toThrow('followupDate is required');
    await expect(svc().create('l1', { followupDate: '2026-02-31' }, owner)).rejects.toThrow('not a valid Asia/Kolkata date');
    await expect(svc().create('l1', { followupDate: day(0), followupTime: '00:00' }, owner)).rejects.toThrow('must be in the future');
    await expect(svc().create('l1', { dueAt: 'not a date' }, owner)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets the owner and Admin add follow-ups; a colleague in scope gets 403 and nothing is written', async () => {
    await expect(buildFollowups().service.create('l1', { followupDate: day(2) }, admin())).resolves.toBeDefined();
    const ctx = buildFollowups();
    await expect(ctx.service.create('l1', { followupDate: day(2) }, colleague)).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('uses the write intent, so a hidden lead is 404 and a former owner is refused before any write', async () => {
    const ctx = buildFollowups({ accessError: new NotFoundException('Lead not found') });
    await expect(ctx.service.create('l1', { followupDate: day(2) }, owner)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.access.findAccessibleLead).toHaveBeenCalledWith('l1', owner, expect.anything(), 'write');
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('answers 404 and writes nothing when the lead was archived after the access check', async () => {
    const ctx = buildFollowups({ locks: { lead: { id: 'l1', ownerId: 'u1', deletedAt: new Date() } } });
    await expect(ctx.service.create('l1', { followupDate: day(2) }, owner)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.lifecycle.processLifecycle).not.toHaveBeenCalled();
    expect(ctx.events.deliverAfterCommit).not.toHaveBeenCalled();
  });

  describe('creationRequestId', () => {
    it('replays the stored follow-up without a new transaction when the same request is repeated', async () => {
      const dueAt = new Date(Date.now() + 2 * 86_400_000);
      const stored = followupRow({ creationRequestId: 'req-1', dueAt, type: 'Call' });
      const ctx = buildFollowups();
      ctx.prisma.followUp.findUnique.mockResolvedValueOnce(stored);
      const result: any = await ctx.service.create('l1', { type: 'Call', dueAt: dueAt.toISOString(), creationRequestId: 'req-1' }, owner);
      expect(result.id).toBe('f1');
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });
    it('answers 409 SALES_CRM_IDEMPOTENCY_CONFLICT when the token was used for different work', async () => {
      const ctx = buildFollowups();
      ctx.prisma.followUp.findUnique.mockResolvedValueOnce(followupRow({ creationRequestId: 'req-1', type: 'Meeting' }));
      const error: any = await ctx.service.create('l1', { type: 'Call', dueAt: inFuture(), creationRequestId: 'req-1' }, owner).catch((e) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_IDEMPOTENCY_CONFLICT' });
    });
    it('treats a unique-constraint loss against a simultaneous identical request as a replay', async () => {
      const dueAt = new Date(Date.now() + 2 * 86_400_000);
      const ctx = buildFollowups();
      ctx.prisma.followUp.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(followupRow({ creationRequestId: 'req-2', dueAt, type: 'Call' }));
      ctx.prisma.$transaction.mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
      const result: any = await ctx.service.create('l1', { type: 'Call', dueAt: dueAt.toISOString(), creationRequestId: 'req-2' }, owner);
      expect(result.id).toBe('f1');
    });
  });
});

describe('WP-11 follow-ups: list (route 1)', () => {
  it('reads with the read intent, orders by due time and flags overdue follow-ups', async () => {
    const ctx = buildFollowups({ followup: followupRow({ dueAt: new Date(Date.now() - 10 * 60_000) }) });
    const result: any[] = await ctx.service.list('l1', owner);
    expect(ctx.access.findAccessibleLead).toHaveBeenCalledWith('l1', owner, expect.anything(), 'read');
    expect(ctx.prisma.followUp.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { leadId: 'l1' }, orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }] }));
    expect(result[0].isOverdue).toBe(true);
  });
  it('does not flag a follow-up that is only a few minutes late, or a completed one', async () => {
    const recent = buildFollowups({ followup: followupRow({ dueAt: new Date(Date.now() - 2 * 60_000) }) });
    expect(((await recent.service.list('l1', owner)) as any[])[0].isOverdue).toBe(false);
    const done = buildFollowups({ followup: followupRow({ status: 'Completed', dueAt: new Date(Date.now() - 3_600_000) }) });
    expect(((await done.service.list('l1', owner)) as any[])[0].isOverdue).toBe(false);
  });
  it('is 404 for a hidden lead and writes nothing', async () => {
    const ctx = buildFollowups({ accessError: new NotFoundException('Lead not found') });
    await expect(ctx.service.list('l1', owner)).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.prisma.followUp.findMany).not.toHaveBeenCalled();
  });
  it('redacts sensitive note text for a reader who is neither the owner, an admin nor the creator', async () => {
    const ctx = buildFollowups({ followup: followupRow({ note: 'call me on +919000000001', createdById: 'someone' }) });
    const view: any[] = await ctx.service.list('l1', colleague);
    expect(view[0].note).toBe('******');
    const own: any[] = await buildFollowups({ followup: followupRow({ note: 'call me on +919000000001' }) }).service.list('l1', owner);
    expect(own[0].note).toBe('call me on +919000000001');
  });
});

describe('WP-11 follow-ups: edit and reschedule (routes 3 and 6, Admin only)', () => {
  it('refuses everyone but Admin and Super Admin with 403 before reading anything', async () => {
    const ctx = buildFollowups();
    await expect(ctx.service.update('l1', 'f1', { note: 'x' }, owner)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(ctx.service.updateById('f1', { note: 'x' }, colleague)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(ctx.service.remove('l1', 'f1', owner)).rejects.toBeInstanceOf(ForbiddenException);
    expect(ctx.access.findAccessibleLead).not.toHaveBeenCalled();
    expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('requires at least one field', async () => {
    await expect(buildFollowups().service.update('l1', 'f1', {}, admin())).rejects.toThrow('at least one');
  });
  it('reschedules under the lead and follow-up locks, dual-writes the date strings, recalculates and audits', async () => {
    const ctx = buildFollowups();
    const dueAt = new Date(Date.now() + 3 * 86_400_000);
    await ctx.service.update('l1', 'f1', { dueAt: dueAt.toISOString(), nextAction: ' New plan ' }, admin());
    expect(ctx.order).toEqual(['tx:begin', 'lock:lead', 'lock:followup', 'followup.updateMany', 'recalc', 'activity', 'event:followup.updated', 'tx:commit', 'deliver']);
    const call = ctx.tx.followUp.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'f1', leadId: 'l1', status: 'Pending' });
    expect(call.data).toMatchObject({ dueAt, followupDate: istDate(dueAt), nextAction: 'New plan' });
    expect(call.data.followupTime).toMatch(/^\d{2}:\d{2}$/);
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'followup.updated', actorId: 'admin', metadata: { followupId: 'f1' } });
  });
  it('allows a note-only correction on an overdue Pending follow-up but rejects a past reschedule', async () => {
    const overdue = followupRow({ dueAt: new Date(Date.now() - 86_400_000) });
    await expect(buildFollowups({ followup: overdue }).service.update('l1', 'f1', { note: 'fix typo' }, admin())).resolves.toBeDefined();
    await expect(buildFollowups({ followup: overdue }).service.update('l1', 'f1', { dueAt: inFuture(-60_000) }, admin())).rejects.toThrow('must be in the future');
  });
  it('reopens a completed follow-up only with a future due time and clears completedAt', async () => {
    const completed = followupRow({ status: 'Completed', dueAt: new Date(Date.now() - 86_400_000), completedAt: new Date() });
    await expect(buildFollowups({ followup: completed, locks: { followup: { id: 'f1', leadId: 'l1', status: 'Completed' } } }).service.update('l1', 'f1', { status: 'Pending' }, admin())).rejects.toThrow('must be in the future');
    const ctx = buildFollowups({ followup: completed, locks: { followup: { id: 'f1', leadId: 'l1', status: 'Completed' } } });
    await ctx.service.update('l1', 'f1', { status: 'Pending', dueAt: inFuture() }, admin());
    expect(ctx.tx.followUp.updateMany.mock.calls[0][0].data).toMatchObject({ status: 'Pending', completedAt: null });
    expect(ctx.tx.followUp.updateMany.mock.calls[0][0].where.status).toBe('Completed');
  });
  it('marks a follow-up Completed through an edit and stamps completedAt', async () => {
    const ctx = buildFollowups();
    await ctx.service.update('l1', 'f1', { status: 'Completed' }, admin());
    expect(ctx.tx.followUp.updateMany.mock.calls[0][0].data.completedAt).toBeInstanceOf(Date);
  });
  it('is 404 for a follow-up on another lead or a missing one, and 409 when the guarded update loses', async () => {
    await expect(buildFollowups({ locks: { followup: { id: 'f1', leadId: 'other', status: 'Pending' } } }).service.update('l1', 'f1', { note: 'x' }, admin())).rejects.toBeInstanceOf(NotFoundException);
    await expect(buildFollowups({ locks: { followup: null } }).service.update('l1', 'f1', { note: 'x' }, admin())).rejects.toBeInstanceOf(NotFoundException);
    const lost = buildFollowups();
    lost.tx.followUp.updateMany.mockResolvedValueOnce({ count: 0 });
    const error: any = await lost.service.update('l1', 'f1', { note: 'x' }, admin()).catch((e) => e);
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_FOLLOWUP_CONFLICT' });
    expect(lost.events.deliverAfterCommit).not.toHaveBeenCalled();
  });
  it('PATCH /followups/:id resolves the lead from the follow-up and is 404 when it does not exist', async () => {
    const ctx = buildFollowups();
    await ctx.service.updateById('f1', { note: 'x' }, admin());
    expect(ctx.access.findAccessibleLead).toHaveBeenCalledWith('l1', expect.anything(), expect.anything(), 'write');
    const missing = buildFollowups();
    missing.prisma.followUp.findUnique.mockResolvedValueOnce(null);
    await expect(missing.service.updateById('nope', { note: 'x' }, admin())).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('WP-11 follow-ups: complete (route 5)', () => {
  const note = { completionNote: 'Spoke to Asha' };
  it('completes through the shared lifecycle service, records the notifying event and delivers after commit', async () => {
    const ctx = buildFollowups();
    await ctx.service.complete('l1', 'f1', note, owner);
    expect(ctx.lifecycle.processLifecycle.mock.calls[0][1]).toMatchObject({ completedFollowupId: 'f1', source: 'COMPLETION', activityType: 'Follow-up Done', activityComment: 'Spoke to Asha', activityStageDetails: { completedFollowupId: 'f1' } });
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'followup.completed', aggregateId: 'f1', followupId: 'f1' });
    expect(ctx.order).toEqual(['tx:begin', 'lock:lead', 'lock:followup', 'lifecycle:COMPLETION', 'event:followup.completed', 'tx:commit', 'deliver']);
  });
  it('403 for a colleague, 404 for another lead\'s follow-up, 400 when already completed', async () => {
    await expect(buildFollowups().service.complete('l1', 'f1', note, colleague)).rejects.toBeInstanceOf(ForbiddenException);
    const other = buildFollowups();
    other.prisma.followUp.findUnique.mockResolvedValueOnce({ leadId: 'other', status: 'Pending' });
    await expect(other.service.complete('l1', 'f1', note, owner)).rejects.toBeInstanceOf(NotFoundException);
    const done = buildFollowups();
    done.prisma.followUp.findUnique.mockResolvedValueOnce({ leadId: 'l1', status: 'Completed' });
    await expect(done.service.complete('l1', 'f1', note, owner)).rejects.toThrow('already completed');
    expect(done.prisma.$transaction).not.toHaveBeenCalled();
  });
  it('409 SALES_CRM_FOLLOWUP_CONFLICT when somebody completed it between the read and the lock', async () => {
    const ctx = buildFollowups({ locks: { followup: { id: 'f1', leadId: 'l1', status: 'Completed' } } });
    const error: any = await ctx.service.complete('l1', 'f1', note, owner).catch((e) => e);
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({ code: 'SALES_CRM_FOLLOWUP_CONFLICT' });
    expect(ctx.lifecycle.processLifecycle).not.toHaveBeenCalled();
    expect(ctx.events.record).not.toHaveBeenCalled();
  });
});

describe('WP-11 follow-ups: delete (route 4)', () => {
  it('deletes under both locks, recalculates the next follow-up and records an audit-only event with the removed values', async () => {
    const ctx = buildFollowups();
    const result = await ctx.service.remove('l1', 'f1', admin());
    expect(result).toEqual({ success: true });
    expect(ctx.order).toEqual(['tx:begin', 'lock:lead', 'lock:followup', 'followup.deleteMany', 'recalc', 'event:followup.deleted', 'tx:commit', 'deliver']);
    expect(ctx.events.record.mock.calls[0][1]).toMatchObject({ eventType: 'followup.deleted', aggregateId: 'f1', metadata: { followupId: 'f1', removed: { type: 'Call', status: 'Pending' } } });
  });
  it('is 404 for a follow-up that is not on the lead and writes nothing', async () => {
    const ctx = buildFollowups({ locks: { followup: { id: 'f1', leadId: 'other', status: 'Pending' } } });
    await expect(ctx.service.remove('l1', 'f1', admin())).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.tx.followUp.deleteMany).not.toHaveBeenCalled();
    expect(ctx.events.record).not.toHaveBeenCalled();
  });
});
