import { BadRequestException } from '@nestjs/common';
import { isValidEmailDestination, listDestinations, maskEmail, maskPhone, resolveDestination, whatsappDigits } from '../../src/modules/business/sales-crm/communications/communication-destination';
import { claimsCommunicationRecord, isCommunicationRecord, isReservedCommunicationActivityType } from '../../src/modules/business/sales-crm/communications/communication.constants';

const lead = {
  email: 'asha.k@acme-corp.test',
  phone: '+91 90000 00001',
  alternatePhone: '(+91) 90000-00002',
  phones: [{ id: 'ph1', type: 'PRIMARY', normalizedPhone: '+919000000001' }, { id: 'ph2', type: 'WHATSAPP', normalizedPhone: '+919000000009' }],
};

function codeOf(fn: () => unknown): string | undefined {
  try { fn(); } catch (error: any) { expect(error).toBeInstanceOf(BadRequestException); return error.getResponse().code; }
  throw new Error('expected a 400');
}

describe('WP-19 destinations', () => {
  it('masks email and phone so neither the address nor the number can be recovered', () => {
    expect(maskEmail('asha.k@acme-corp.test')).toBe('a***@a***.test');
    expect(maskEmail('not-an-email')).toBeNull();
    expect(maskPhone('+91 90000 00001')).toBe('******0001');
    expect(maskPhone('12')).toBeNull();
  });

  it('validates email shape conservatively and WhatsApp as 10-15 digits', () => {
    expect(isValidEmailDestination('a@b.co')).toBe(true);
    for (const bad of ['a@b', 'a b@c.com', '@c.com', 'a@.com', `${'x'.repeat(250)}@a.com`, '']) expect(isValidEmailDestination(bad)).toBe(false);
    expect(whatsappDigits('+91 (900) 000-0001')).toBe('919000000001');
    expect(whatsappDigits('12345')).toBeNull();
    expect(whatsappDigits('9'.repeat(16))).toBeNull();
    expect(whatsappDigits('+91 900 ext 1')).toBeNull();
  });

  it('lists masked destinations per channel and never a raw value in the public fields', () => {
    const whatsapp = listDestinations(lead, 'whatsapp');
    expect(whatsapp.map((d) => d.ref)).toEqual(['lead.phone', 'lead.alternatePhone', 'lead.phones:ph1', 'lead.phones:ph2']);
    expect(whatsapp.every((d) => d.masked === null || /^\*{6}\d{4}$/.test(d.masked))).toBe(true);
    expect(listDestinations(lead, 'email')[0]).toMatchObject({ ref: 'lead.email', class: 'lead_email', masked: 'a***@a***.test', valid: true });
    expect(listDestinations(lead, 'teams')).toEqual([]);
  });

  it('resolves only this lead\'s references, for the right channel, and never echoes a value in the error', () => {
    expect(resolveDestination(lead, 'email', 'lead.email').class).toBe('lead_email');
    expect(resolveDestination(lead, 'whatsapp', 'lead.phones:ph2').class).toBe('lead_phone_entry');
    expect(codeOf(() => resolveDestination(lead, 'whatsapp', 'lead.phones:other-lead-phone'))).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
    expect(codeOf(() => resolveDestination(lead, 'email', 'lead.phone'))).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
    expect(codeOf(() => resolveDestination(lead, 'whatsapp', 'lead.email'))).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
    expect(codeOf(() => resolveDestination(lead, 'email', undefined))).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
    expect(codeOf(() => resolveDestination({ ...lead, email: 'broken@' }, 'email', 'lead.email'))).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
    expect(codeOf(() => resolveDestination({ ...lead, alternatePhone: null }, 'whatsapp', 'lead.alternatePhone'))).toBe('SALES_CRM_COMMUNICATION_DESTINATION_INVALID');
    try { resolveDestination({ ...lead, email: 'broken@' }, 'email', 'lead.email'); } catch (error: any) { expect(JSON.stringify(error.getResponse())).not.toContain('broken'); }
  });
});

describe('WP-19 reserved activity types', () => {
  it.each(['Email Logged', 'whatsapp logged', '  Teams   Logged ', 'Email Sent', 'WhatsApp Opened', 'Teams Share', 'TEAMS FAILED'])('reserves %p', (type) => {
    expect(isReservedCommunicationActivityType(type)).toBe(true);
  });
  it.each(['Call', 'Note', 'Email follow-up call', 'Meeting', 'Emailed'])('leaves %p to the generic route', (type) => {
    expect(isReservedCommunicationActivityType(type)).toBe(false);
  });
  it('recognises a forged communication marker and a stored communication record', () => {
    expect(claimsCommunicationRecord({ kind: 'communication' })).toBe(true);
    expect(claimsCommunicationRecord({ kind: 'call' })).toBe(false);
    expect(claimsCommunicationRecord(['communication'])).toBe(false);
    expect(isCommunicationRecord({ activityType: 'Note', stageDetails: { kind: 'communication' } })).toBe(true);
    expect(isCommunicationRecord({ activityType: 'Email Sent', stageDetails: null })).toBe(true);
    expect(isCommunicationRecord({ activityType: 'Call', stageDetails: { phoneUsed: '+91' } })).toBe(false);
  });
});
