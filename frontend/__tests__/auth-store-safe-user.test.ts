import { SAFE_USER_KEYS, safeUser, useAuthStore } from '@/store/auth.store';

const leaked = {
  id: 'u1', email: 'person@integration.invalid', name: 'Test Person', designation: 'Analyst', position: 'Analyst',
  role: { id: 'r1', name: 'EMPLOYEE', level: 5, description: 'x' }, department: { id: 'd1', name: 'Ops', color: '#10b981', description: 'x' },
  ctcAnnual: 'secret', basicSalary: 'secret', bankName: 'secret', accountNumber: 'secret', ifscCode: 'secret',
  panNumber: 'secret', aadhaarNumber: 'secret', uanNumber: 'secret', dateOfBirth: 'secret', phone: 'secret', password: 'secret',
};
const SENSITIVE = ['ctcAnnual', 'basicSalary', 'bankName', 'accountNumber', 'ifscCode', 'panNumber', 'aadhaarNumber', 'uanNumber', 'dateOfBirth', 'phone', 'password'];

describe('auth store keeps only safe user fields', () => {
  beforeEach(() => { localStorage.clear(); useAuthStore.setState({ user: null, token: null, isAuthenticated: false }); });

  it('safeUser drops pay, bank, ID and personal fields and trims role and department', () => {
    const out: any = safeUser(leaked);
    for (const k of SENSITIVE) expect(out).not.toHaveProperty(k);
    expect(out.role).toEqual({ id: 'r1', name: 'EMPLOYEE', level: 5 });
    expect(out.department).toEqual({ id: 'd1', name: 'Ops', color: '#10b981' });
    for (const k of Object.keys(out)) expect(SAFE_USER_KEYS as readonly string[]).toContain(k);
  });

  it('setAuth and updateUser never store them, and the saved copy has none', () => {
    useAuthStore.getState().setAuth(leaked as any, 'token');
    useAuthStore.getState().updateUser({ panNumber: 'secret', name: 'Renamed' } as any);
    const user: any = useAuthStore.getState().user;
    expect(user.name).toBe('Renamed');
    for (const k of SENSITIVE) expect(user).not.toHaveProperty(k);
    const saved = localStorage.getItem('apex-auth') ?? '';
    expect(saved).not.toContain('secret');
  });

  it('an older saved copy (version 0) is cleaned when it is read back', async () => {
    localStorage.setItem('apex-auth', JSON.stringify({ state: { user: leaked, token: 't', isAuthenticated: true }, version: 0 }));
    await useAuthStore.persist.rehydrate();
    const user: any = useAuthStore.getState().user;
    expect(user.id).toBe('u1');
    for (const k of SENSITIVE) expect(user).not.toHaveProperty(k);
    expect(localStorage.getItem('apex-auth') ?? '').not.toContain('secret');
  });
});
