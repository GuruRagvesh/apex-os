import { cleanStringList, normalizeCompanyName, normalizeEmail, normalizeOptionalPhone, splitFullName } from '../../src/modules/business/sales-crm/common/sales-crm-normalization';
import { readFileSync } from 'fs';
import { join } from 'path';
import { SalesCrmMasterDataService } from '../../src/modules/business/sales-crm/master-data/sales-crm-master-data.service';

describe('WP-13 shared normalisation (ported from the standalone CRM)', () => {
  it('creates one deterministic company identity key', () => {
    expect(normalizeCompanyName('  Acme   Corp. ')).toBe('acme corp');
    expect(normalizeCompanyName('ACME-CORP')).toBe('acme corp');
    expect(normalizeCompanyName('Acme Corp')).toBe(normalizeCompanyName('acme   CORP!!!'));
  });

  it('splits a full POC name without losing middle or surname parts', () => {
    expect(splitFullName('Asha')).toEqual({ firstName: 'Asha', lastName: '' });
    expect(splitFullName('  Asha  Rix  ')).toEqual({ firstName: 'Asha', lastName: 'Rix' });
    expect(splitFullName('Asha Kumari Rix')).toEqual({ firstName: 'Asha', lastName: 'Kumari Rix' });
  });

  it('normalizes optional phone values to digits only', () => {
    expect(normalizeOptionalPhone('+91 90000-00001')).toBe('919000000001');
    expect(normalizeOptionalPhone('  ')).toBeUndefined();
    expect(normalizeOptionalPhone(undefined)).toBeUndefined();
    expect(normalizeOptionalPhone(null)).toBeUndefined();
    expect(normalizeOptionalPhone('n/a')).toBeUndefined();
  });

  it('handles Unicode compatibility forms (NFKC) before lower-casing', () => {
    // full-width letters and a non-breaking space fold to the ASCII key
    expect(normalizeCompanyName('ＡＣＭＥ Ｃｏｒｐ')).toBe('acme corp');
    expect(normalizeCompanyName('Ünïcode Ltd')).toBe('n code ltd'); // non-ASCII letters are separators, as in the source
  });

  it('a name with no alphanumerics has an empty key (callers must treat that as invalid)', () => {
    expect(normalizeCompanyName(' --- ')).toBe('');
  });

  it('normalizes e-mail the way the lower(email) unique indexes compare it', () => {
    expect(normalizeEmail('  Asha@Acme.TEST ')).toBe('asha@acme.test');
  });

  it('cleans a string list: trims, drops blanks, removes duplicates, keeps order', () => {
    expect(cleanStringList([' Java ', '', 'Java', 'Python', '  '])).toEqual(['Java', 'Python']);
    expect(cleanStringList(undefined)).toEqual([]);
    expect(cleanStringList(null)).toEqual([]);
  });
});

describe('the WP-08 Database service uses the same company key (no second authoritative normaliser)', () => {
  const service: any = new SalesCrmMasterDataService({} as any, {} as any, {} as any);
  const names = ['Acme', 'ACME Corp.', 'Acme  &  Sons', 'beta-labs', 'Gamma 2.0', '  Delta  ', 'Ünïcode Ltd', 'ＡＣＭＥ Corp', 'x'];

  it.each(names)('%s', (name) => {
    expect(service.normalize(name)).toBe(normalizeCompanyName(name));
  });

  it('and it is built from the same function, not a copy', () => {
    const source = readFileSync(join(__dirname, '../../src/modules/business/sales-crm/master-data/sales-crm-master-data.service.ts'), 'utf8');
    expect(source).toContain("from '../common/sales-crm-normalization'");
    expect(source).toMatch(/normalize\(value: string\)\s*\{\s*return normalizeCompanyName\(value\);\s*\}/);
  });
});
