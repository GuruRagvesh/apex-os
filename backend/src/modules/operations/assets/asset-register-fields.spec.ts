import { BadRequestException } from '@nestjs/common';
import { entityOf, readRegisterFields, specsApply, specsText } from './asset-register-fields';

describe('asset register fields (Block 7 item 1)', () => {
  const read = (body: any, opts: Partial<Parameters<typeof readRegisterFields>[1]> = {}) => readRegisterFields(body, { specsApply: true, ...opts });

  it('reads only the fields sent; empty text clears', () => {
    expect(read({})).toEqual({});
    expect(read({ brand: ' Lenovo ', serialNumber: 'PF-123', entityName: '' })).toEqual({ brand: 'Lenovo', serialNumber: 'PF-123', entityName: null, brandModel: 'Lenovo' });
  });

  it('keeps brandModel and modelNumber filled from brand and model, unless they are sent', () => {
    expect(read({ brand: 'Dell', model: 'Latitude 5440' })).toMatchObject({ brandModel: 'Dell Latitude 5440', modelNumber: 'Latitude 5440' });
    expect(read({ model: 'T14' }, { current: { brand: 'Lenovo', model: null } })).toMatchObject({ brandModel: 'Lenovo T14', modelNumber: 'T14' });
    // Sent by the request itself: the service writes those as before, the helper leaves them alone.
    const own = read({ brand: 'Dell', model: 'X', brandModel: 'Typed', modelNumber: 'M1' });
    expect(own).not.toHaveProperty('brandModel');
    expect(own).not.toHaveProperty('modelNumber');
    // Clearing both brand and model never empties the required brandModel.
    expect(read({ brand: '', model: '' })).not.toHaveProperty('brandModel');
  });

  it('condition is Working or Damaged; company is one of the entities', () => {
    expect(read({ condition: 'damaged', entityName: 'VRN' })).toEqual({ condition: 'DAMAGED', entityName: 'VRN' });
    expect(() => read({ condition: 'Broken' })).toThrow(BadRequestException);
    expect(() => read({ entityName: 'Someone Else Ltd' })).toThrow(BadRequestException);
  });

  it('warranty end is a plain date', () => {
    expect(read({ warrantyEndsOn: '2028-03-31' }).warrantyEndsOn).toEqual(new Date('2028-03-31T00:00:00.000Z'));
    expect(read({ warrantyEndsOn: '' }).warrantyEndsOn).toBeNull();
    expect(() => read({ warrantyEndsOn: '31/03/2028' })).toThrow(BadRequestException);
  });

  it('specs: CPU, RAM, storage, other; numbers checked; the text specification follows unless typed', () => {
    const out = read({ specs: { cpu: 'i5-1335U', ramGb: '16', storageGb: 512, other: 'Win 11' } });
    expect(out.specs).toEqual({ cpu: 'i5-1335U', ramGb: 16, storageGb: 512, other: 'Win 11' });
    expect(out.specification).toBe('i5-1335U · 16 GB RAM · 512 GB · Win 11');
    expect(read({ specs: { ramGb: 8 }, specification: 'typed' })).not.toHaveProperty('specification');
    expect(read({ specs: { cpu: '', ramGb: '' } })).toEqual({ specs: null });
    expect(() => read({ specs: { ramGb: 'lots' } })).toThrow(BadRequestException);
    expect(() => read({ specs: { ramGb: 0 } })).toThrow(BadRequestException);
    expect(() => read({ specs: { cpu: 'i5' } }, { specsApply: false })).toThrow(/no specs/);
    expect(read({ specs: null }, { specsApply: false })).toEqual({ specs: null });
  });

  it('specs apply to types marked hasSpecs, and to computers until types are marked', () => {
    expect(specsApply({ name: 'LAPTOP', hasSpecs: false })).toBe(true);
    expect(specsApply({ name: 'Desktop', hasSpecs: false })).toBe(true);
    expect(specsApply({ name: 'MONITOR', hasSpecs: false })).toBe(false);
    expect(specsApply({ name: 'MONITOR', hasSpecs: true })).toBe(true);
    expect(specsApply(null)).toBe(false);
  });

  it('specsText', () => {
    expect(specsText(null)).toBeNull();
    expect(specsText({ cpu: null, ramGb: null, storageGb: 256, other: null })).toBe('256 GB');
  });

  it('entityOf: as saved, else Company for owned and the vendor entity for rented', () => {
    expect(entityOf({ entityName: 'VRN', ownership: 'OWNED', vendorName: null })).toBe('VRN');
    expect(entityOf({ entityName: null, ownership: 'OWNED', vendorName: null })).toBe('Company');
    expect(entityOf({ entityName: null, ownership: 'RENTED', vendorName: 'DAD' })).toBe('Dot & Dash');
    expect(entityOf({ entityName: null, ownership: 'RENTED', vendorName: 'Someone' })).toBeNull();
  });
});
