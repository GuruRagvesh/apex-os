import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { LEAD_ENTRY_TYPES, LEAD_PRIORITIES, LEAD_STAGES } from '../../src/modules/business/sales-crm/leads/lead.constants';
import { leadEntryType, normalizeIdentityText, normalizePhone, phoneRows, validateLeadIdentity } from '../../src/modules/business/sales-crm/leads/lead-identity';
import { STAGE_FOLLOWUP_MAP, hasAutoFollowup, resolveFollowupAction, resolveFollowupType } from '../../src/modules/business/sales-crm/followups/stage-followup-mapping';
import { FOLLOWUP_OVERDUE_GRACE_MS, getFollowupOverdueCutoff, isFollowupOverdue } from '../../src/modules/business/sales-crm/followups/followup-logic';
import { istDate, istTime, parseIstDateTime } from '../../src/modules/business/sales-crm/followups/followup-time';
import { IsCrmId } from '../../src/modules/business/sales-crm/leads/dto/crm-id.decorator';
import { containsSensitiveText } from '../../src/modules/business/sales-crm/leads/lead-response.mapper';

describe('WP-09 ported source logic', () => {
  it('has the 17 stages of the WP-05 constraint, 3 priorities and 2 entry types', () => {
    expect(LEAD_STAGES).toHaveLength(17);
    expect(new Set(LEAD_STAGES).size).toBe(17);
    expect(LEAD_PRIORITIES).toEqual(['High', 'Medium', 'Low']);
    expect(LEAD_ENTRY_TYPES).toEqual(['STANDARD', 'LINKEDIN']);
  });

  describe('lead identity', () => {
    it('defaults to STANDARD and requires company, poc, email and phone', () => {
      expect(leadEntryType({})).toBe('STANDARD');
      expect(() => validateLeadIdentity({ company: 'A', poc: 'B', email: 'c@d.test', phone: '+919000000001' })).not.toThrow();
      expect(() => validateLeadIdentity({ company: 'A', poc: ' ', email: '', phone: '+919000000001' })).toThrow('Standard leads require: poc, email');
    });
    it('lets a LinkedIn lead omit the phone but requires the LinkedIn id', () => {
      expect(() => validateLeadIdentity({ entryType: 'LINKEDIN', linkedin: 'in/asha' })).not.toThrow();
      expect(() => validateLeadIdentity({ entryType: 'LINKEDIN' })).toThrow('LinkedIn ID or URL is required for LinkedIn leads');
    });
    it('normalises phones to +digits and enforces 7 to 15 digits', () => {
      expect(normalizePhone('+91 90000-00001')).toBe('+919000000001');
      expect(normalizePhone('1234567')).toBe('+1234567');
      expect(normalizePhone('123456789012345')).toBe('+123456789012345');
      expect(() => normalizePhone('123456')).toThrow(BadRequestException);
      expect(() => normalizePhone('1234567890123456')).toThrow('7 to 15 digits');
    });
    it('builds primary and alternate rows and rejects equal numbers', () => {
      expect(phoneRows('+91 90000 00001', '+91 90000 00002')).toEqual([
        { type: 'PRIMARY', normalizedPhone: '+919000000001' },
        { type: 'ALTERNATE', normalizedPhone: '+919000000002' },
      ]);
      expect(phoneRows(undefined, undefined)).toEqual([]);
      expect(() => phoneRows('+91 90000 00001', '9190000 00001')).toThrow('Primary and alternate phone must be different');
    });
    it('normalises identity text for duplicate keys', () => {
      expect(normalizeIdentityText('  ACME  Pvt. Ltd.  ')).toBe('acme pvt ltd');
    });
  });

  describe('stage to follow-up mapping', () => {
    it('maps exactly the stages whose forms schedule an action', () => {
      expect(Object.keys(STAGE_FOLLOWUP_MAP)).toEqual(['Created', 'Cold', 'Level 0', 'Level 0(A)', 'Level 1', 'Level 1(A)', 'Level 2', 'Level 3', 'Closed', 'Hold']);
      expect(hasAutoFollowup('Cold')).toBe(true);
      expect(hasAutoFollowup('Level 3')).toBe(true); // Level 3 schedules a Meeting
      expect(hasAutoFollowup('Level 3(A)')).toBe(false);
      expect(resolveFollowupType('Level 1(A)')).toBe('Callback');
      expect(resolveFollowupType('Closed')).toBe('Follow-up'); // conditional re-contact
      expect(resolveFollowupType('Level 4')).toBeUndefined();
    });
    it('prefers a client action and falls back to the default', () => {
      expect(resolveFollowupAction('Cold', '  Ring them  ')).toBe('Ring them');
      expect(resolveFollowupAction('Cold')).toBe('Make the first call');
      expect(resolveFollowupAction('Hold')).toBe('Revisit the parked lead');
      expect(resolveFollowupAction('Level 5')).toBe('Follow up after Level 5');
    });
  });

  describe('overdue logic', () => {
    const now = new Date('2026-11-05T10:00:00Z');
    it('is overdue exactly at the five-minute grace boundary and not before', () => {
      expect(FOLLOWUP_OVERDUE_GRACE_MS).toBe(300_000);
      expect(getFollowupOverdueCutoff(now).toISOString()).toBe('2026-11-05T09:55:00.000Z');
      expect(isFollowupOverdue({ status: 'Pending', dueAt: new Date('2026-11-05T09:55:00Z') }, now)).toBe(true);
      expect(isFollowupOverdue({ status: 'Pending', dueAt: new Date('2026-11-05T09:55:01Z') }, now)).toBe(false);
      expect(isFollowupOverdue({ status: 'Completed', dueAt: new Date('2026-11-01T00:00:00Z') }, now)).toBe(false);
    });
  });

  describe('Asia/Kolkata follow-up strings', () => {
    it('round-trips a valid date and time', () => {
      const instant = parseIstDateTime('2026-11-05', '10:30')!;
      expect(instant.toISOString()).toBe('2026-11-05T05:00:00.000Z');
      expect(istDate(instant)).toBe('2026-11-05');
      expect(istTime(instant)).toBe('10:30');
    });
    it('treats a missing time as midnight and rejects impossible or malformed values', () => {
      expect(parseIstDateTime('2026-11-06')!.toISOString()).toBe('2026-11-05T18:30:00.000Z');
      expect(parseIstDateTime('2026-02-30', '09:00')).toBeNull();
      expect(parseIstDateTime('tomorrow')).toBeNull();
      expect(parseIstDateTime('2026-11-05', '25:00')).toBeNull();
      expect(parseIstDateTime(undefined)).toBeNull();
    });
  });

  describe('sensitive text detection', () => {
    it('flags email addresses and phone numbers only', () => {
      expect(containsSensitiveText('mail asha@acme.test about it')).toBe(true);
      expect(containsSensitiveText('call +91 90000 00001 tomorrow')).toBe(true);
      expect(containsSensitiveText('discussed pricing')).toBe(false);
      expect(containsSensitiveText(null)).toBe(false);
    });
  });

  describe('@IsCrmId', () => {
    class Probe { @IsCrmId() id!: string; }
    it('accepts cuid ids and rejects empty or odd values (UUID-only validators are not used)', async () => {
      for (const ok of ['cmhk7v6h50000x0abc123def45', 'seed_lead-1']) expect(await validate(plainToInstance(Probe, { id: ok }))).toHaveLength(0);
      for (const bad of ['', 'a b', '../x', 'x'.repeat(65)]) expect((await validate(plainToInstance(Probe, { id: bad }))).length).toBeGreaterThan(0);
    });
  });
});
