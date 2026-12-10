import { LEAD_DATA_FIELDS, missingDataFields } from '../../src/modules/business/sales-crm/dashboard/lead-reports-rules';

/** Leads with Incomplete Information (owner 2026-12-09): the data fields of Add Lead. */
describe('Leads with Incomplete Information rules', () => {
  const full = { company: 'Acme', poc: 'Asha', email: 'a@acme.test', phone: '+91 98765 43210', linkedin: 'in/asha', companySize: '50-200', headquarters: 'Pune', location: 'Pune', designation: 'CTO', leadSource: 'Website' };

  it("offers Add Lead's ten fields, in its order", () => {
    expect(LEAD_DATA_FIELDS.map(([, label]) => label)).toEqual(['Company Name', 'POC', 'Email', 'Phone', 'LinkedIn', 'Company Size', 'Headquarters', 'Location', 'Designation', 'Lead Source']);
  });

  it('lists missing and placeholder values; an alternate or indexed number counts as a phone', () => {
    expect(missingDataFields(full)).toEqual([]);
    expect(missingDataFields({ ...full, linkedin: ' ', headquarters: 'n/a', phone: null })).toEqual(['Phone', 'LinkedIn', 'Headquarters']);
    expect(missingDataFields({ ...full, phone: null, alternatePhone: '9876543210' })).toEqual([]);
    expect(missingDataFields({ ...full, phone: null, indexedPhones: ['+919876543210'] })).toEqual([]);
  });

  it('counts only the picked fields (all when none are picked)', () => {
    const lead = { ...full, linkedin: null, designation: '-', email: '' };
    expect(missingDataFields(lead, ['designation'])).toEqual(['Designation']);
    expect(missingDataFields(lead, ['company', 'poc'])).toEqual([]);
    expect(missingDataFields(lead, [])).toEqual(['Email', 'LinkedIn', 'Designation']);
  });
});
