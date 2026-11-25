import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { CompleteFollowupDto } from '../../src/modules/business/sales-crm/followups/dto/complete-followup.dto';
import { CreateFollowupDto } from '../../src/modules/business/sales-crm/followups/dto/create-followup.dto';
import { UpdateFollowupDto } from '../../src/modules/business/sales-crm/followups/dto/update-followup.dto';

// The same pipe options as main.ts: unknown properties are rejected.
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
const run = (metatype: any, value: any, type: 'body' | 'query' = 'body') => pipe.transform(value, { type, metatype });
const ok = async (metatype: any, value: any, type: 'body' | 'query' = 'body') => run(metatype, value, type);
const bad = async (metatype: any, value: any, message?: string, type: 'body' | 'query' = 'body') => {
  let caught: any;
  try { await run(metatype, value, type); } catch (error) { caught = error; }
  expect(caught).toBeDefined();
  if (message) expect(JSON.stringify(caught.getResponse())).toContain(message);
};

describe('WP-11 DTO validation', () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();

  describe('CreateFollowupDto', () => {
    it('accepts the exact body the existing client sends', async () => {
      await ok(CreateFollowupDto, { type: 'Call', note: 'ring', followupDate: '2026-11-05', followupTime: '10:30' });
      await ok(CreateFollowupDto, { followupDate: '2026-11-05', followupTime: '', type: 'Call', note: '' });
    });
    it('turns blank optional strings into absent values, so the legacy empty time and note still work', async () => {
      const dto: any = await run(CreateFollowupDto, { followupDate: '2026-11-05', followupTime: '', note: '  ' });
      expect(dto.followupTime).toBeUndefined();
      expect(dto.note).toBeUndefined();
    });
    it('accepts the source body (dueAt) with the optional idempotency token', async () => {
      await ok(CreateFollowupDto, { type: 'Meeting', nextAction: 'Demo', note: 'n', dueAt: future, creationRequestId: 'req-1' });
    });
    it('rejects a dueAt without a zone, a malformed legacy date or time, and an oversized field', async () => {
      await bad(CreateFollowupDto, { dueAt: '2026-11-05T10:30:00' }, 'dueAt must be an ISO date-time containing Z');
      await bad(CreateFollowupDto, { followupDate: '05/11/2026' }, 'followupDate must be YYYY-MM-DD');
      await bad(CreateFollowupDto, { followupDate: '2026-11-05', followupTime: '9am' }, 'followupTime must be HH:mm');
      await bad(CreateFollowupDto, { followupDate: '2026-11-05', type: 'x'.repeat(101) });
      await bad(CreateFollowupDto, { followupDate: '2026-11-05', nextAction: 'x'.repeat(501) });
      await bad(CreateFollowupDto, { followupDate: '2026-11-05', note: 'x'.repeat(5001) });
      await bad(CreateFollowupDto, { followupDate: '2026-11-05', creationRequestId: 'x'.repeat(101) });
    });
    it('accepts only the Pending status and rejects unknown fields', async () => {
      await ok(CreateFollowupDto, { followupDate: '2026-11-05', status: 'Pending' });
      await bad(CreateFollowupDto, { followupDate: '2026-11-05', status: 'Completed' });
      await bad(CreateFollowupDto, { followupDate: '2026-11-05', createdById: 'someone' });
    });
  });

  describe('UpdateFollowupDto', () => {
    it('accepts status, dueAt, nextAction and note, each on its own', async () => {
      await ok(UpdateFollowupDto, { status: 'Completed' });
      await ok(UpdateFollowupDto, { status: 'Pending', dueAt: future });
      await ok(UpdateFollowupDto, { nextAction: 'Send deck' });
      await ok(UpdateFollowupDto, { note: '' });
    });
    it('rejects Cancelled (there is no such status), a zoneless dueAt, an empty nextAction and unknown fields', async () => {
      await bad(UpdateFollowupDto, { status: 'Cancelled' });
      await bad(UpdateFollowupDto, { dueAt: '2026-11-05T10:30:00' }, 'dueAt must be an ISO date-time');
      await bad(UpdateFollowupDto, { nextAction: '' });
      await bad(UpdateFollowupDto, { leadId: 'other' });
    });
  });

  describe('CompleteFollowupDto', () => {
    it('requires a completion note and trims it', async () => {
      expect(((await run(CompleteFollowupDto, { completionNote: '  Spoke  ' })) as any).completionNote).toBe('Spoke');
      await bad(CompleteFollowupDto, {});
      await bad(CompleteFollowupDto, { completionNote: '   ' });
      await bad(CompleteFollowupDto, { completionNote: 'x'.repeat(5001) });
    });
  });
});
