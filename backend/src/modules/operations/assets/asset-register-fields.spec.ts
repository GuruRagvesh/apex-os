import { Prisma } from '@prisma/client';
import { joinBrandModel, readRegisterFields, specsColumn, specsText } from './asset-register-fields';

describe('register fields (brand, model, serial, specs, warranty, condition, entity)', () => {
  it('reads only the fields that were sent, trimmed', () => {
    expect(readRegisterFields({ brandModel: 'ignored here', vendorName: 'x' })).toEqual({});
    expect(readRegisterFields({ brand: '  Acme ', model: 'Book 14', serialNumber: ' SN-1 ', entityName: ' Company ' }))
      .toEqual({ brand: 'Acme', model: 'Book 14', serialNumber: 'SN-1', entityName: 'Company' });
  });

  it('treats empty text and null as "clear it"', () => {
    expect(readRegisterFields({ brand: '   ', model: null, condition: '', warrantyEndsOn: '', specs: null }))
      .toEqual({ brand: null, model: null, condition: null, warrantyEndsOn: null, specs: null });
  });

  it('caps text lengths', () => {
    expect(() => readRegisterFields({ brand: 'b'.repeat(81) })).toThrow('brand must be shorter than or equal to 80 characters');
    expect(() => readRegisterFields({ model: 'm'.repeat(121) })).toThrow('model must be shorter');
    expect(() => readRegisterFields({ serialNumber: 's'.repeat(121) })).toThrow('serialNumber must be shorter');
    expect(readRegisterFields({ brand: `  ${'b'.repeat(80)}  ` }).brand).toHaveLength(80);
  });

  it('refuses text fields sent as something else', () => {
    expect(() => readRegisterFields({ brand: 42 })).toThrow('brand must be a string');
    expect(() => readRegisterFields({ serialNumber: { $ne: '' } })).toThrow('serialNumber must be a string');
  });

  it('takes the warranty end as a real yyyy-MM-dd date', () => {
    expect(readRegisterFields({ warrantyEndsOn: '2027-02-28' }).warrantyEndsOn).toEqual(new Date('2027-02-28T00:00:00.000Z'));
    expect(() => readRegisterFields({ warrantyEndsOn: '2027-02-30' })).toThrow('not a real date');
    expect(() => readRegisterFields({ warrantyEndsOn: '28/02/2027' })).toThrow('yyyy-MM-dd');
    expect(() => readRegisterFields({ warrantyEndsOn: '2027-02-28T10:00:00Z' })).toThrow('yyyy-MM-dd');
  });

  it('keeps one spelling for the companies Apex knows, and takes any other rental company as typed', () => {
    for (const e of ['Company', 'VRN', 'Dot & Dash']) expect(readRegisterFields({ entityName: e }).entityName).toBe(e);
    expect(readRegisterFields({ entityName: ' VRN ' }).entityName).toBe('VRN');
    expect(readRegisterFields({ entityName: '' }).entityName).toBeNull();
    expect(readRegisterFields({ entityName: null }).entityName).toBeNull();
    expect(readRegisterFields({ entityName: 'dot & dash' }).entityName).toBe('Dot & Dash');
    expect(readRegisterFields({ entityName: ' Rentex  Ltd ' }).entityName).toBe('Rentex Ltd');
    expect(() => readRegisterFields({ entityName: 'x'.repeat(61) })).toThrow('at most 60');
    expect(() => readRegisterFields({ entityName: 42 })).toThrow('entityName must be');
  });

  it('takes the condition from the fixed list, in any case', () => {
    expect(readRegisterFields({ condition: ' fair ' }).condition).toBe('FAIR');
    for (const c of ['NEW', 'GOOD', 'FAIR', 'DAMAGED']) expect(readRegisterFields({ condition: c }).condition).toBe(c);
    expect(() => readRegisterFields({ condition: 'BROKEN' })).toThrow('condition must be one of NEW, GOOD, FAIR, DAMAGED');
  });

  it('keeps specs a small object of text values', () => {
    expect(readRegisterFields({ specs: { cpu: ' Core X5 ', ramGb: '16', storageGb: '', other: null } }).specs).toEqual({ cpu: 'Core X5', ramGb: '16' });
    expect(readRegisterFields({ specs: { cpu: '  ' } }).specs).toBeNull();
    expect(() => readRegisterFields({ specs: { gpu: 'X' } })).toThrow('specs can hold only cpu, ramGb, storageGb, other');
    expect(() => readRegisterFields({ specs: { ramGb: 16 } })).toThrow('specs can hold only');
    expect(() => readRegisterFields({ specs: { other: 'o'.repeat(81) } })).toThrow('at most 80 characters');
    expect(() => readRegisterFields({ specs: ['Core X5'] })).toThrow('specs can hold only');
    expect(() => readRegisterFields({ specs: 'Core X5' })).toThrow('specs can hold only');
  });

  it('builds the older columns from the new fields', () => {
    expect(joinBrandModel('Acme', 'Book 14')).toBe('Acme Book 14');
    expect(joinBrandModel('Acme', null)).toBe('Acme');
    expect(joinBrandModel(null, ' Book 14 ')).toBe('Book 14');
    expect(joinBrandModel(null, '')).toBeNull();
    expect(specsText({ cpu: 'Core X5', ramGb: '16', storageGb: '512', other: 'Backlit keys' })).toBe('Core X5 · 16 GB RAM · 512 GB · Backlit keys');
    expect(specsText({ storageGb: '1 TB SSD' })).toBe('1 TB SSD');
    expect(specsText(null)).toBeNull();
    expect(specsColumn(null)).toBe(Prisma.DbNull);
    expect(specsColumn({ cpu: 'Core X5' })).toEqual({ cpu: 'Core X5' });
  });
});
