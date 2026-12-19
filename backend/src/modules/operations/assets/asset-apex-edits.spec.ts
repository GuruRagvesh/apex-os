import { apexEditChecks, keptValues, loadApexEdits } from './asset-apex-edits';

const db = (events: any[]) => ({
  companyAsset: { findMany: jest.fn().mockResolvedValue([{ id: 'a7', assetCode: 'TRAP-07' }]) },
  assetAuditEvent: { findMany: jest.fn().mockResolvedValue(events) },
  assetType: { findMany: jest.fn().mockResolvedValue([{ id: 't1', name: 'Keyboard' }]) },
});
const master = (row: Record<string, unknown>) => [{ key: 'MASTER', name: 'Asset Master Sheet', rows: [{ __row: 11, 'Asset ID': 'TRAP-07', ...row }] }];

describe('asset details HR corrected in Apex', () => {
  it('keeps HR\'s latest value for each detail it changed, and only those', async () => {
    const edits = await loadApexEdits(db([
      { entityId: 'a7', before: { specification: 'K120', purchaseCost: '1500' }, after: { specification: 'K120 Blue', purchaseCost: '1500' } },
      { entityId: 'a7', before: { specification: 'K120 Blue', acquisitionDate: null }, after: { specification: 'K120 Black', acquisitionDate: '2026-04-20T00:00:00.000Z' } },
    ]), ['TRAP-07']);
    const kept = keptValues(edits.get('TRAP-07'));
    expect(kept).toEqual({ specification: 'K120 Black', acquisitionDate: new Date('2026-04-20T00:00:00.000Z') });
    expect(kept).not.toHaveProperty('purchaseCost');
  });

  it('tells HR when the sheet still says something else', async () => {
    const edits = await loadApexEdits(db([{ entityId: 'a7', before: { specification: 'K120' }, after: { specification: 'K120 Black' } }]), ['TRAP-07']);
    const [check] = apexEditChecks(master({ Specification: 'K120' }) as any, edits);
    expect(check).toMatchObject({ sheet: 'Asset Master Sheet', row: '11', assetCode: 'TRAP-07' });
    expect(check.text).toBe('Specification: HR changed it in Apex to "K120 Black", but the sheet says "K120". Apex kept "K120 Black"; change the sheet to match.');
  });

  it('says nothing once the sheet matches HR\'s value (any case), or when HR edited nothing', async () => {
    const edits = await loadApexEdits(db([{ entityId: 'a7', before: { purchaseCost: '1500' }, after: { purchaseCost: '1800' } }]), ['TRAP-07']);
    expect(apexEditChecks(master({ 'Purchase Cost': '₹1,800' }) as any, edits)).toEqual([]);
    expect(apexEditChecks(master({ Specification: 'k120' }) as any, await loadApexEdits(db([]), ['TRAP-07']))).toEqual([]);
  });

  it('reads money and dates the way the import does', async () => {
    const edits = await loadApexEdits(db([{ entityId: 'a7', before: { purchaseCost: '1500', acquisitionDate: null }, after: { purchaseCost: '1800', acquisitionDate: '2026-04-20T00:00:00.000Z' } }]), ['TRAP-07']);
    const texts = apexEditChecks(master({ 'Purchase Cost': 1500, 'Purchase/Issue Date': '' }) as any, edits).map(c => c.text);
    expect(texts).toEqual([
      'Purchase/Issue Date: HR changed it in Apex to "20 Apr 2026", but the sheet leaves it empty. Apex kept "20 Apr 2026"; change the sheet to match.',
      'Purchase Cost: HR changed it in Apex to "1,800", but the sheet says "1,500". Apex kept "1,800"; change the sheet to match.',
    ]);
  });
});
