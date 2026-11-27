import { holderResolver, pickAccount, sureMatches } from './asset-holder-match';
import { masterStatus, planAssets, samePerson, sameSheetPerson, SheetRow, MasterRow } from './asset-workbook-plan';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const row = (over: Partial<SheetRow>): SheetRow => ({
  code: 'L-01', person: 'Asha Rao', from: d('2026-04-01'), to: null, returned: false,
  branch: 'AI', condition: 'Good', hod: 'Lead', repairingCost: null, repairingDate: null, ...over,
});
const m = (over: Partial<MasterRow>): MasterRow => ({ code: 'L-01', person: 'Asha Rao', status: 'ACTIVE', issueDate: d('2026-04-01'), returnDate: null, ...over });

describe('asset holder matching', () => {
  const people = [
    { id: 'u1', name: 'Aniket Phapale' },
    { id: 'admin', name: 'Shubham Suryawanshi', role: { name: 'ADMIN' } },
    { id: 'mgr', name: 'Shubham Suryawanshi', role: { name: 'MANAGER' } },
    { id: 'u3', name: 'Irfan' },
  ];

  it('matches full names and first + last names', () => {
    expect(sureMatches('Aniket Dattatray Phapale', people).map((p) => p.id)).toEqual(['u1']);
    expect(sureMatches('  aniket   PHAPALE ', people).map((p) => p.id)).toEqual(['u1']);
  });

  it('picks the admin login when one person has two accounts', () => {
    expect(pickAccount(sureMatches('Shubham Suryawanshi', people))?.id).toBe('admin');
  });

  it('remembers links already made in Apex for a sheet name', () => {
    const resolve = holderResolver(people, [{ employeeName: 'Irfan Mulla', employeeId: 'u3' }]);
    expect(resolve('Irfan Mulla')).toEqual({ userId: 'u3', how: 'linked-before' });
    expect(resolve('Niraj Thakur')).toEqual({ userId: null, how: 'not-in-apex' });
  });
});

describe('asset workbook plan', () => {
  it('reads Master statuses however they are typed', () => {
    expect(masterStatus('ACTIVE')).toBe('ACTIVE');
    expect(masterStatus('Not active')).toBe('NOT_ACTIVE');
    expect(masterStatus('non active')).toBe('NOT_ACTIVE');
    expect(masterStatus('Returned to Vendor')).toBe('RETURNED_TO_VENDOR');
  });

  it('treats a one-letter surname slip as the same person', () => {
    expect(sameSheetPerson('Komal Wable', 'Komal Wabale')).toBe(true);
    expect(sameSheetPerson('Sonali', 'Sonali Karveer')).toBe(false);
    expect(sameSheetPerson('Asha Rao', 'Asha Roy')).toBe(false);
  });

  it('counts a row typed twice once', () => {
    const [plan] = planAssets([m({})], [row({}), row({})]);
    expect(plan.rows).toHaveLength(1);
    expect(plan.notes[0]).toMatch(/typed twice/);
  });

  it('closes earlier holders and keeps history when the Master names the holder', () => {
    const [plan] = planAssets(
      [m({ person: 'Asha Rao', status: 'NOT_ACTIVE' }), m({ person: 'Ravi Kumar', status: 'ACTIVE' })],
      [row({ person: 'Asha Rao' }), row({ person: 'Ravi Kumar', from: d('2026-06-01') })],
    );
    expect(plan.holder).toBe('Ravi Kumar');
    expect(plan.rows.find((r) => r.person === 'Asha Rao')).toMatchObject({ returned: true, to: d('2026-06-01') });
    expect(plan.status).toBe('ALLOCATED');
  });

  it('marks a returned-to-vendor asset as gone and closes its open rows', () => {
    const [plan] = planAssets([m({ status: 'RETURNED_TO_VENDOR', returnDate: d('2026-08-06') })], [row({})]);
    expect(plan.status).toBe('RETURNED_TO_VENDOR');
    expect(plan.vendorReturnDate).toEqual(d('2026-08-06'));
    expect(plan.rows[0]).toMatchObject({ returned: true, to: d('2026-08-06') });
  });

  it('never guesses when the sheets disagree', () => {
    const [returnedButActive] = planAssets([m({})], [row({ returned: true, to: d('2026-06-12'), condition: 'Bad' })]);
    expect(returnedButActive.rows).toHaveLength(2);
    expect(returnedButActive.rows[0].conditionAtReturn).toBe('Bad');
    expect(returnedButActive.rows[1]).toMatchObject({ returned: false, fromMaster: true });
    expect(returnedButActive.rows[1].checkWithHr).toMatch(/still shows/);

    const [heldButNobodyActive] = planAssets([m({ status: 'NOT_ACTIVE' })], [row({})]);
    expect(heldButNobodyActive.rows[0].checkWithHr).toMatch(/nobody is Active/);
  });

  it('keeps a holder with no dates at all, starting on the import date', () => {
    const [plan] = planAssets([m({ person: 'Prince', issueDate: null })], [], { fallbackDate: d('2026-11-16') });
    expect(plan.rows[0]).toMatchObject({ person: 'Prince', from: d('2026-11-16'), returned: false });
  });

  it('uses the Employee ID to decide who is who, whatever the spelling', () => {
    expect(samePerson({ person: 'Ajaysing Chavhan', employeeCode: 'OWN0019' }, { person: 'Ajay Singh', employeeCode: 'own0019' })).toBe(true);
    expect(samePerson({ person: 'Asha Rao', employeeCode: 'OWN0001' }, { person: 'Asha Rao', employeeCode: 'OWN0002' })).toBe(false);
    const [plan] = planAssets(
      [m({ person: 'Ajay Singh', employeeCode: 'OWN0019' })],
      [row({ person: 'Ajaysing Sanjaysing Chavhan', employeeCode: 'OWN0019' })],
    );
    expect(plan.rows).toHaveLength(1);
    expect(plan.rows[0]).toMatchObject({ returned: false, checkWithHr: null, employeeCode: 'OWN0019' });
  });
});
