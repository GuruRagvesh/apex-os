import { COMPANY_ID_PATTERN, EmployeeIdService, normaliseCompanyId } from './employee-id.service';

describe('EmployeeIdService (company Employee ID)', () => {
  let prisma: any; let tx: any; let service: EmployeeIdService;
  const hr = { id: 'hr', name: 'Hema Testname', isActive: true, isHR: true, role: { name: 'ADMIN' } };

  beforeEach(() => {
    tx = { user: { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() }, operationalEvent: { create: jest.fn() } };
    prisma = {
      user: { findUnique: jest.fn((q: any) => Promise.resolve(q.where.id === 'hr' ? hr : { id: 'u1', name: 'Asha Testname', employeeId: 'TE-12', isSystemAccount: false })) },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    service = new EmployeeIdService(prisma);
  });

  it('accepts OWN + 4 digits only', () => {
    expect(COMPANY_ID_PATTERN.test('OWN0027')).toBe(true);
    expect(COMPANY_ID_PATTERN.test('OWN27')).toBe(false);
    expect(COMPANY_ID_PATTERN.test('TE-12')).toBe(false);
    expect(normaliseCompanyId(' own0027 ')).toBe('OWN0027');
  });

  it('changes the ID and logs the old value and the reason', async () => {
    const out = await service.change('hr', 'u1', { employeeId: 'own0027', reason: 'Company ID from HR list' });
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'u1' }, data: { employeeId: 'OWN0027' } });
    expect(tx.operationalEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'EMPLOYEE_ID_CHANGED', beforeValue: { employeeId: 'TE-12' }, afterValue: { employeeId: 'OWN0027' } }) });
    expect(out.message).toBe("Asha Testname's Employee ID is now OWN0027.");
  });

  it('refuses a bad format, a missing reason, a taken ID and non-HR users', async () => {
    await expect(service.change('hr', 'u1', { employeeId: 'OWN27', reason: 'typo fix' })).rejects.toThrow('OWN followed by 4 digits');
    await expect(service.change('hr', 'u1', { employeeId: 'OWN0027', reason: '' })).rejects.toThrow('reason');
    tx.user.findFirst.mockResolvedValue({ name: 'Chanda Fakename' });
    await expect(service.change('hr', 'u1', { employeeId: 'OWN0024', reason: 'Company list' })).rejects.toThrow('OWN0024 already belongs to Chanda Fakename.');
    Object.assign(hr, { isHR: false, role: { name: 'EMPLOYEE' } });
    await expect(service.change('hr', 'u1', { employeeId: 'OWN0027', reason: 'Company list' })).rejects.toThrow('Only HR and admins');
  });
});
