import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { CheckLeadIdentityDto } from '../../src/modules/business/sales-crm/leads/dto/check-lead-identity.dto';
import { CreateActivityDto } from '../../src/modules/business/sales-crm/leads/dto/create-activity.dto';
import { CreateCallLogDto } from '../../src/modules/business/sales-crm/leads/dto/create-call-log.dto';
import { CreateLeadDto } from '../../src/modules/business/sales-crm/leads/dto/create-lead.dto';
import { CreateNoteDto } from '../../src/modules/business/sales-crm/leads/dto/create-note.dto';
import { LeadListQueryDto } from '../../src/modules/business/sales-crm/leads/dto/lead-list-query.dto';
import { StageChangeDto } from '../../src/modules/business/sales-crm/leads/dto/stage-change.dto';
import { UpdateActivityDto } from '../../src/modules/business/sales-crm/leads/dto/update-activity.dto';
import { UpdateColumnsDto } from '../../src/modules/business/sales-crm/leads/dto/update-columns.dto';
import { UpdateLeadDto } from '../../src/modules/business/sales-crm/leads/dto/update-lead.dto';

// The same pipe options as main.ts: unknown properties are rejected.
const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
const run = (metatype: any, value: any) => pipe.transform(value, { type: 'body', metatype });
const ok = async (metatype: any, value: any) => expect(await run(metatype, value)).toBeDefined();
const bad = async (metatype: any, value: any, message?: string) => {
  let caught: any;
  try {
    await run(metatype, value);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeDefined();
  if (message) expect(JSON.stringify(caught.getResponse())).toContain(message);
};

describe('WP-09 DTO validation', () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();

  describe('CreateLeadDto', () => {
    it('accepts what the existing client sends, including blank optional strings', async () => {
      await ok(CreateLeadDto, { company: 'Acme', poc: 'Asha', email: 'a@acme.test', phone: '+919000000001', alternatePhone: '', designation: '', linkedin: '', website: '', leadStage: 'Created', leadSource: '', priority: 'Medium', age: 30, initialNotes: '' });
    });
    it('accepts the WP-05 source fields and a cuid company id', async () => {
      await ok(CreateLeadDto, { entryType: 'LINKEDIN', linkedin: 'in/asha', companyId: 'cmhk7v6h50000x0abc123def45', technologies: ['aws'], tags: ['hot'], score: 100, age: 150, groupOwner: 'Group A', customFields: { a: 1 } });
    });
    it('rejects unknown fields, bad vocabularies and out-of-range numbers', async () => {
      await bad(CreateLeadDto, { company: 'A', surprise: true }, 'property surprise should not exist');
      await bad(CreateLeadDto, { leadStage: 'Prospect' });
      await bad(CreateLeadDto, { priority: 'Urgent' });
      await bad(CreateLeadDto, { entryType: 'WALKIN' });
      await bad(CreateLeadDto, { score: 101 });
      await bad(CreateLeadDto, { age: -1 });
      await bad(CreateLeadDto, { companyId: 'not a id' });
      await bad(CreateLeadDto, { tags: [1] });
    });
  });

  describe('UpdateLeadDto', () => {
    it('is the create body without owner, stage and entry type', async () => {
      await ok(UpdateLeadDto, { company: 'Acme', score: 10, leadSource: 'Referral' });
      await bad(UpdateLeadDto, { ownerId: 'u2' }, 'property ownerId should not exist');
      await bad(UpdateLeadDto, { leadStage: 'Cold' }, 'property leadStage should not exist');
      await bad(UpdateLeadDto, { entryType: 'LINKEDIN' }, 'property entryType should not exist');
    });
  });

  describe('LeadListQueryDto', () => {
    it('converts page and pageSize and bounds them', async () => {
      const q = await run(LeadListQueryDto, { page: '2', pageSize: '50', overdueOnly: 'true', sortDirection: 'asc' });
      expect(q).toMatchObject({ page: 2, pageSize: 50, overdueOnly: true, sortDirection: 'asc' });
      await bad(LeadListQueryDto, { page: '0' });
      await bad(LeadListQueryDto, { pageSize: '101' });
      await bad(LeadListQueryDto, { sortBy: 'password' });
      await bad(LeadListQueryDto, { leadStage: 'Prospect' });
    });
    it('leaves the query empty when no parameters are sent (legacy array response)', async () => {
      const q = await run(LeadListQueryDto, {});
      expect(q.page).toBeUndefined();
      expect(q.pageSize).toBeUndefined();
    });
  });

  describe('CheckLeadIdentityDto', () => {
    it('takes a phone, an e-mail or a LinkedIn URL, never blank', async () => {
      await ok(CheckLeadIdentityDto, { phone: '+919000000001' });
      await ok(CheckLeadIdentityDto, { email: 'a@b.test' });
      await ok(CheckLeadIdentityDto, { linkedin: 'linkedin.com/in/asha' });
      await bad(CheckLeadIdentityDto, { linkedin: '' });
      await bad(CheckLeadIdentityDto, { phone: '' });
    });
  });

  describe('StageChangeDto', () => {
    const base = { stage: 'Cold', comment: 'Spoke to them', followupDueAt: future };
    it('accepts a zoned follow-up date, the stage the caller saw and a UUID request id', async () => {
      await ok(StageChangeDto, { ...base, expectedStage: 'Created', stageChangeRequestId: '123e4567-e89b-42d3-a456-426614174000', followupType: 'First Call', stageDetails: { a: 'b' } });
    });
    it('rejects a date without a zone, a bad stage, an empty comment and a non-UUID request id', async () => {
      await bad(StageChangeDto, { ...base, followupDueAt: '2030-01-01T10:00:00' }, 'followupDueAt must be an ISO date-time containing Z or an explicit UTC offset');
      await bad(StageChangeDto, { ...base, stage: 'Prospect' });
      await bad(StageChangeDto, { ...base, expectedStage: 'Prospect' });
      await bad(StageChangeDto, { ...base, comment: '' });
      await bad(StageChangeDto, { ...base, stageChangeRequestId: 'abc' }, 'stageChangeRequestId must be a valid UUID');
    });
  });

  describe('CreateActivityDto', () => {
    it('accepts the legacy client body (stage, followupDate, followupTime, unzoned occurredAt)', async () => {
      await ok(CreateActivityDto, { activityType: 'Call', comment: 'x', stage: 'Cold', occurredAt: '2026-11-05T10:30', followupDate: '2026-11-06', followupTime: '10:30', followupNote: 'n' });
    });
    it('accepts the source body and rejects bad input', async () => {
      await ok(CreateActivityDto, { activityType: 'Follow-up Done', comment: 'done', completedFollowupId: 'cmhk7v6h50000x0abc123def45', followupDueAt: future });
      await bad(CreateActivityDto, { comment: 'no type' });
      await bad(CreateActivityDto, { activityType: 'Call', followupDueAt: '2030-01-01T10:00:00' });
      await bad(CreateActivityDto, { activityType: 'Call', extra: 1 }, 'property extra should not exist');
    });
  });

  describe('UpdateActivityDto', () => {
    it('allows corrections only, not follow-up fields', async () => {
      await ok(UpdateActivityDto, { comment: 'fixed', message: 'm', occurredAt: future });
      await bad(UpdateActivityDto, { followupDueAt: future }, 'property followupDueAt should not exist');
      await bad(UpdateActivityDto, { stage: 'Cold' }, 'property stage should not exist');
    });
  });

  describe('CreateCallLogDto', () => {
    const base = { phoneUsed: '+919000000001', callOutcome: 'Connected', durationMinutes: 5, notes: 'Went well' };
    it('accepts a complete call log', async () => {
      await ok(CreateCallLogDto, { ...base, followupDueAt: future, nextAction: 'Send proposal', latitude: '12.9', longitude: '77.5' });
    });
    it('rejects an unknown outcome, negative or excessive duration, short phone and empty notes', async () => {
      await bad(CreateCallLogDto, { ...base, callOutcome: 'Hung up' });
      await bad(CreateCallLogDto, { ...base, durationMinutes: -1 });
      await bad(CreateCallLogDto, { ...base, durationMinutes: 1441 });
      await bad(CreateCallLogDto, { ...base, phoneUsed: '123' });
      await bad(CreateCallLogDto, { ...base, notes: '' });
    });
  });

  describe('CreateNoteDto and UpdateColumnsDto', () => {
    it('bound the note body and the column list', async () => {
      await ok(CreateNoteDto, { body: 'hello' });
      await bad(CreateNoteDto, { body: '' });
      await bad(CreateNoteDto, { body: 'x'.repeat(10_001) });
      await ok(UpdateColumnsDto, { columns: [{ id: 'company', visible: true }] });
      await bad(UpdateColumnsDto, { columns: 'company' });
      await bad(UpdateColumnsDto, { columns: Array.from({ length: 101 }, () => ({})) });
    });
  });
});
