import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import DuplicatePhoneWarning, { useDuplicatePhoneCheck } from '../DuplicatePhoneWarning';

const mockCheck = jest.fn();
jest.mock('@apex/sales-crm-shared/api', () => ({ salesCrmLeadsApi: { checkIdentity: (...args: unknown[]) => mockCheck(...args) } }));
jest.mock('@apex/sales-crm-shared', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
function Form() {
  const [phone, setPhone] = useState('');
  const lookup = useDuplicatePhoneCheck(phone, phone.replace(/\D/g, '').length >= 7);
  return <><input aria-label="Phone" value={phone} onChange={e => setPhone(e.target.value)} /><DuplicatePhoneWarning id="warning" lookup={lookup} /></>;
}
const enter = (value: string) => fireEvent.change(screen.getByLabelText('Phone'), { target: { value } });
const advance = async () => { await act(async () => { jest.advanceTimersByTime(400); }); };
beforeEach(() => { jest.useFakeTimers(); mockCheck.mockReset(); });
afterEach(() => jest.useRealTimers());

it('debounces the lookup and shows authorised matches with clear fallbacks', async () => {
  mockCheck.mockResolvedValue({ duplicate: true, matches: [{ leadId: 'l1', leadName: 'Vodafone', ownerName: 'Snehal', stage: 'Level 4' }, { leadId: 'l2' }] });
  render(<Form />); enter('+919000000001');
  expect(screen.getByRole('status')).toHaveTextContent('Checking');
  expect(mockCheck).not.toHaveBeenCalled(); await advance();
  expect(screen.getByRole('alert')).toHaveTextContent('This phone number already exists.');
  for (const text of ['Vodafone', 'Snehal', 'Level 4', 'Name not recorded', 'Owner not recorded', 'Stage not recorded']) expect(screen.getByText(text)).toBeInTheDocument();
});
it('aborts and ignores stale responses, clears the warning on removal, and treats a failure differently from no match', async () => {
  let resolveOld!: (value: unknown) => void;
  mockCheck.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; })).mockResolvedValueOnce({ duplicate: false, matches: [] });
  render(<Form />); enter('+919000000001'); await advance();
  const signal: AbortSignal = mockCheck.mock.calls[0][1];
  enter('+919000000002'); expect(signal.aborted).toBe(true); await advance();
  await act(async () => resolveOld({ duplicate: true, matches: [{ leadId: 'secret', leadName: 'Stale lead' }] }));
  expect(screen.queryByText('Stale lead')).toBeNull(); expect(screen.queryByRole('alert')).toBeNull();
  mockCheck.mockRejectedValueOnce(new Error('offline'));
  enter('+919000000003'); await advance(); expect(screen.getByRole('alert')).toHaveTextContent('Could not check');
  enter(''); expect(screen.queryByRole('alert')).toBeNull();
});
it('a restricted match shows only the generic warning', async () => {
  mockCheck.mockResolvedValue({ duplicate: true, matches: [] });
  render(<Form />); enter('+919000000001'); await advance();
  expect(screen.getByRole('alert').textContent).toBe(' This phone number already exists.');
  expect(screen.queryByText('Owner:')).toBeNull();
});
