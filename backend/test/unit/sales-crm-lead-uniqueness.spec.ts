import { BadRequestException, ConflictException } from '@nestjs/common';
import { LeadsService } from '../../src/modules/business/sales-crm/leads.service';
import { linkedinKey, phoneRows, samePhoneForms } from '../../src/modules/business/sales-crm/leads/lead-identity';
import { duplicateGroups } from '../../src/modules/business/sales-crm/dashboard/lead-reports-rules';

/** Owner 2026-12-19: a lead that repeats a saved phone, e-mail or LinkedIn URL is refused; the reports show every saved lead. */
describe('Lead uniqueness', () => {
  it('reads every way of writing one LinkedIn profile as the same profile', () => {
    for (const value of ['https://www.linkedin.com/in/Asha-Rao/', 'http://linkedin.com/in/asha-rao?utm=1', 'in.linkedin.com/in/asha-rao', 'asha-rao', 'https://wwwhttps://www.linkedin.com/in/asha-rao/en', ' linkedin.com/in/asha-rao#about '])
      expect(linkedinKey(value)).toBe('in/asha-rao');
    expect(linkedinKey('https://www.linkedin.com/in/jos%C3%A9')).toBe(linkedinKey('linkedin.com/in/josé'));
    expect(linkedinKey('linkedin.com/company/asha-rao')).not.toBe('in/asha-rao');
    for (const value of ['', null, undefined, '-', 'N/A', 'https://www.linkedin.com/', 'linkedin.com/in/', 'linkedin']) expect(linkedinKey(value)).toBe('');
  });

  it('the Duplicate Leads Report groups by LinkedIn URL', () => {
    const lead = (id: string, linkedin: string | null) => ({ id, linkedin, company: 'C', poc: id, email: null, phone: null, alternatePhone: null, indexedPhones: [] });
    expect(duplicateGroups([lead('a', 'asha'), lead('b', 'https://linkedin.com/in/Asha/'), lead('c', null), lead('d', null)], 'linkedin')).toEqual([{ key: 'in/asha', leadIds: ['a', 'b'] }]);
  });

  it('looks a number up in every form it may be stored in', () => {
    expect(samePhoneForms(['+919876543210']).sort()).toEqual(['+09876543210', '+919876543210', '+9876543210']);
    expect(samePhoneForms(['+9876543210'])).toContain('+919876543210');
    expect(samePhoneForms(['+442012345678'])).toEqual(['+442012345678']);
    expect(() => phoneRows('+91 98765 43210', '9876543210')).toThrow('Primary and alternate phone must be different');
  });

  describe('adding and editing', () => {
    const stored = [{ id: 'old', email: 'asha@x.test', linkedin: 'https://in.linkedin.com/in/asha' }];
    const world = () => {
      const service: any = Object.create(LeadsService.prototype);
      const tx = { lead: { findMany: jest.fn(async (_args: any) => stored) }, $executeRaw: jest.fn(async () => 0) };
      service.prisma = { ...tx, $queryRaw: jest.fn(async () => []) };
      return { service, tx };
    };
    it('refuses a repeated LinkedIn URL or e-mail and names it; a different one passes', async () => {
      const { service, tx } = world();
      await expect(service.assertContactUnique(tx, { linkedin: 'asha' })).rejects.toThrow('A lead with this LinkedIn URL already exists.');
      await expect(service.assertContactUnique(tx, { email: ' ASHA@x.test' })).rejects.toBeInstanceOf(ConflictException);
      await expect(service.assertContactUnique(tx, { email: 'new@x.test', linkedin: 'linkedin.com/in/asha2' })).resolves.toBeUndefined();
      expect(tx.$executeRaw).toHaveBeenCalled();
      expect(tx.lead.findMany.mock.calls[0][0].where.deletedAt).toBeNull();
    });
    it('a lead with neither value is not looked up, and the lead being edited is left out', async () => {
      const { service, tx } = world();
      await service.assertContactUnique(tx, { email: '', linkedin: '-' });
      expect(tx.lead.findMany).not.toHaveBeenCalled();
      await service.assertContactUnique(tx, { email: 'new@x.test' }, 'self');
      expect(tx.lead.findMany.mock.calls[0][0].where.id).toEqual({ not: 'self' });
    });
    it('the live check answers for an e-mail or a LinkedIn URL, and refuses an empty question', async () => {
      const { service } = world();
      expect(await service.checkIdentity({ linkedin: 'linkedin.com/in/ASHA' })).toEqual({ duplicate: true, matches: [] });
      expect(await service.checkIdentity({ email: 'other@x.test' })).toEqual({ duplicate: false, matches: [] });
      await expect(service.checkIdentity({})).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
