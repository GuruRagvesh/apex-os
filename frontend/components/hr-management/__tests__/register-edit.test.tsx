// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), put: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { AttendanceMonthly } from '../attendance/attendance-monthly';
import { AttendanceDaily } from '../attendance/attendance-daily';
import { TipProvider } from '../people/people-ui';
import { ATTENDANCE_DESIGN_FIXTURE as FX } from '../attendance/attendance-design-fixture';
import { LeaveNumberDialog, RegisterEditDialog, type EditTarget } from '../attendance/register-edit';
import type { RegisterEditDay } from '../attendance/register-edit-api';

const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const noop = () => undefined;
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TipProvider>{ui}</TipProvider></QueryClientProvider>);

const day = (n: number, over: Partial<RegisterEditDay>): RegisterEditDay => ({ date: `2026-08-0${n}`, code: 'P', status: 'Present', in: '09:20', out: '18:40', counts: ['workingDays', 'present', 'attendancePct'], edited: null, ...over });
const paid = { code: 'L' as const, status: 'Approved Leave', in: null, out: null, counts: ['workingDays', 'paidLeave'] as RegisterEditDay['counts'] };
const MONTH = {
  userId: 'u1', name: 'Test One', month: '2026-08', canEdit: true, blocked: null,
  days: [day(3, {}), day(4, paid), day(5, paid), day(6, paid), day(7, { code: 'A', status: 'Absent', in: null, out: null, counts: ['workingDays', 'noShow', 'attendancePct'] }), day(9, { code: 'WO', status: 'Weekly Off', in: null, out: null, counts: ['weeklyOffs'] })],
};
const open = (over: Partial<EditTarget>, month = {}) => {
  get.mockResolvedValue({ ...MONTH, ...month });
  return withQuery(<RegisterEditDialog target={{ userId: 'u1', name: 'Test One', month: '2026-08', start: 'view', ...over }} onClose={noop} />);
};
const sent = () => post.mock.calls[post.mock.calls.length - 1];
/** The app's own dropdown: open it, then pick. */
const choose = async (label: string | RegExp, option: string) => {
  fireEvent.click(screen.getByRole('button', { name: label }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};

beforeEach(() => { jest.clearAllMocks(); post.mockResolvedValue({ changed: 1 }); });

describe('The pop-up behind a number', () => {
  it('lists each paid leave with its own "Mark as unpaid" button', async () => {
    open({ number: 'paidLeave' });
    const list = within(await screen.findByRole('list'));
    expect(list.getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(list.getByRole('button', { name: 'Mark as unpaid: Wed, 05 Aug 2026' }));
    await waitFor(() => expect(sent()).toEqual(['/hr-analytics/register-edit/u1', expect.objectContaining({ dates: ['2026-08-05'], to: 'UNPAID' }), expect.anything()]));
    // Undo is offered at once.
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sent().slice(0, 2)).toEqual(['/hr-analytics/register-edit/u1/undo', { dates: ['2026-08-05'] }]));
  });

  it('unpaid leave has "Mark as paid"; every day has Mark as, Edit and Delete', async () => {
    open({ number: 'unpaidLeave' }, { days: [day(4, { ...paid, counts: ['unpaidLeave'] })] });
    expect(await screen.findByRole('button', { name: 'Mark as paid: Tue, 04 Aug 2026' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Tue, 04 Aug 2026' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Tue, 04 Aug 2026' })).toBeInTheDocument();
  });

  it('"Mark as" sets a no-show at once; a late day asks for the punch-in first', async () => {
    open({ number: 'noShow' });
    await screen.findByRole('list');
    await choose(/Mark Fri, 07 Aug 2026 as/, 'Holiday');
    await waitFor(() => expect(sent()[1]).toMatchObject({ dates: ['2026-08-07'], to: 'HOLIDAY' }));
    post.mockClear();
    await waitFor(() => expect(screen.getByRole('button', { name: /Mark Fri, 07 Aug 2026 as/ })).toBeEnabled());
    await choose(/Mark Fri, 07 Aug 2026 as/, 'Late day');
    const save = screen.getByRole('button', { name: 'Save 1 day' });
    expect(save).toBeDisabled();
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Punch in'), { target: { value: '10:50' } });
    fireEvent.click(save);
    await waitFor(() => expect(sent()[1]).toMatchObject({ dates: ['2026-08-07'], to: 'PRESENT', in: '10:50' }));
  });

  it('Edit writes a new number: 3 to 1 takes two days out, 3 to 4 asks for the day to add', async () => {
    open({ number: 'paidLeave' });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const number = screen.getByLabelText('New number for Paid leave');
    expect(number).toHaveValue(3);
    fireEvent.change(number, { target: { value: '1' } });
    await choose('What the days become', 'Present');
    fireEvent.click(screen.getByRole('button', { name: 'Save 2 days' }));
    await waitFor(() => expect(sent()[1]).toMatchObject({ dates: ['2026-08-05', '2026-08-06'], to: 'PRESENT' }));
    // No times written, so none are sent and nothing is cut.
    expect(sent()[1].in).toBeUndefined();

    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('New number for Paid leave'), { target: { value: '4' } });
    expect(screen.getByRole('button', { name: 'Save 0 days' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Fri, 07 Aug 2026'));
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 day' }));
    await waitFor(() => expect(sent()[1]).toMatchObject({ dates: ['2026-08-07'], to: 'LEAVE' }));
  });

  it('Delete makes the whole number 0, or takes out one day', async () => {
    open({ number: 'paidLeave' });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 3 days' }));
    await waitFor(() => expect(sent()[1]).toMatchObject({ dates: ['2026-08-04', '2026-08-05', '2026-08-06'], to: 'CLEAR' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Tue, 04 Aug 2026' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 1 day' }));
    await waitFor(() => expect(sent()[1]).toMatchObject({ dates: ['2026-08-04'], to: 'CLEAR' }));
  });

  it('company days off cannot be deleted; a month that cannot change shows why and no buttons', async () => {
    const { unmount } = open({ number: 'weeklyOffs' });
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeDisabled();
    unmount();
    open({ number: 'present' }, { canEdit: false, blocked: 'This month was sent to Finance, so it cannot change.' });
    expect(await screen.findByText(/sent to Finance/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Mark/ })).toBeNull();
  });
});

describe('Leave left', () => {
  const RECORD = { active: true, year: 2026, from: '2026-04-01', to: '2027-03-31', person: { id: 'u1', name: 'Test One', employeeId: null, intern: false, joinedOn: null }, totals: { given: '14', adjusted: '0', lapsed: '0', used: '4', left: '10', unpaid: '0' }, pools: {}, credits: [], days: [] };
  it('Edit saves a new number, Delete saves 0', async () => {
    get.mockResolvedValue(RECORD);
    post.mockResolvedValue({ ok: true, before: { left: '10' }, after: { left: '6.5' } });
    withQuery(<LeaveNumberDialog userId="u1" name="Test One" year={2026} onClose={noop} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Paid leave left, in days'), { target: { value: '6.5' } });
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Agreed with HR' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent()).toEqual(['/attendance/rules/ledger/u1/numbers', { year: 2026, left: '6.5', reason: 'Agreed with HR' }]));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Agreed with HR' } });
    fireEvent.click(screen.getByRole('button', { name: 'Make it 0' }));
    await waitFor(() => expect(sent()[1]).toMatchObject({ left: '0' }));
  });
});

describe('Action column', () => {
  const monthly = (over = {}) => withQuery(<AttendanceMonthly data={FX.monthly} onPrev={noop} onNext={noop} canPrev filtered={false} target={90} {...over} />);
  it('Monthly register: last column, a menu on each row, and every number opens', () => {
    const onEdit = jest.fn();
    monthly({ onEdit, onLeave: noop });
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads.slice(-2)).toEqual(['Paid leave left', 'Action']);
    const r = FX.monthly.rows[0];
    fireEvent.click(screen.getByRole('button', { name: `Actions for ${r.name}` }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onEdit).toHaveBeenLastCalledWith({ userId: r.personId, name: r.name, month: FX.monthly.month, start: 'delete' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `${r.name}: No-show` }));
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ number: 'noShow', start: 'view' }));
    // The name, then 14 numbers.
    expect(within(screen.getByRole('button', { name: `${r.name}: No-show` }).closest('tr')!).getAllByRole('button', { name: new RegExp(`^${r.name}: `) })).toHaveLength(14);
  });

  it('is not there for people who may not edit', () => {
    monthly();
    expect(screen.queryByRole('columnheader', { name: 'Action' })).toBeNull();
    expect(screen.queryByRole('button', { name: /: No-show$/ })).toBeNull();
  });

  it('Daily register: Edit opens that person on that day', () => {
    const onEdit = jest.fn();
    withQuery(<AttendanceDaily data={FX.daily} onPrev={noop} onNext={noop} filtered={false} onEdit={onEdit} />);
    const r = FX.daily.rows[0];
    fireEvent.click(screen.getByRole('button', { name: `Actions for ${r.name}` }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(onEdit).toHaveBeenLastCalledWith({ userId: r.personId, name: r.name, month: FX.daily.date.slice(0, 7), date: FX.daily.date, start: 'edit' });
  });
});

describe('Double click', () => {
  // A mouse sends click, click, then the double click.
  const dbl = (el: Element) => { fireEvent.click(el, { detail: 1 }); fireEvent.click(el, { detail: 2 }); fireEvent.doubleClick(el, { detail: 2 }); };
  const r = FX.monthly.rows[0];
  const monthly = (over = {}) => {
    const onEdit = jest.fn();
    const onLeave = jest.fn();
    withQuery(<AttendanceMonthly data={FX.monthly} onPrev={noop} onNext={noop} canPrev filtered={false} target={90} onEdit={onEdit} onLeave={onLeave} {...over} />);
    return { onEdit, onLeave };
  };
  const number = (name: string) => screen.getByRole('button', { name: `${r.name}: ${name}` });

  it('Monthly register: a number becomes a box and Save opens its days with the new number; one click still opens the pop-up', () => {
    jest.useFakeTimers();
    try {
      const { onEdit } = monthly();
      dbl(number('Present'));
      jest.advanceTimersByTime(1000);
      expect(onEdit).not.toHaveBeenCalled();
      const box = screen.getByLabelText(`${r.name}: Present, in days`);
      expect(box).toHaveValue(r.present);
      fireEvent.change(box, { target: { value: '99' } });
      fireEvent.click(screen.getByRole('button', { name: `Save ${r.name}` }));
      expect(screen.getByRole('alert')).toHaveTextContent('Write whole days');
      fireEvent.change(box, { target: { value: String(r.present - 1) } });
      fireEvent.keyDown(box, { key: 'Enter' });
      expect(onEdit).toHaveBeenCalledWith({ userId: r.personId, name: r.name, month: FX.monthly.month, number: 'present', wanted: r.present - 1, start: 'edit' });
      expect(screen.queryByLabelText(`${r.name}: Present, in days`)).toBeNull();
      onEdit.mockClear();
      fireEvent.click(number('Present'), { detail: 1 });
      expect(onEdit).not.toHaveBeenCalled();
      jest.advanceTimersByTime(400);
      expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ number: 'present', start: 'view' }));
    } finally {
      jest.useRealTimers();
    }
  });

  it('Monthly register: a number that follows from the days opens them to change; Escape leaves a box', () => {
    const { onEdit } = monthly();
    dbl(number('Late days'));
    expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ number: 'lateDays', start: 'edit' }));
    dbl(number('No-show'));
    fireEvent.keyDown(screen.getByLabelText(`${r.name}: No-show, in days`), { key: 'Escape' });
    expect(screen.queryByLabelText(`${r.name}: No-show, in days`)).toBeNull();
  });

  it('Monthly register: paid leave left is saved from the box', async () => {
    const onSaveLeave = jest.fn().mockResolvedValue(undefined);
    monthly({ onSaveLeave, data: { ...FX.monthly, rows: [{ ...r, leaveLeft: 5 }] } });
    dbl(number('Paid leave left'));
    fireEvent.change(screen.getByLabelText(`${r.name}: Paid leave left, in days`), { target: { value: '6.5' } });
    fireEvent.click(screen.getByRole('button', { name: `Save ${r.name}` }));
    await waitFor(() => expect(onSaveLeave).toHaveBeenCalledWith(expect.objectContaining({ personId: r.personId }), '6.5'));
    await waitFor(() => expect(screen.queryByRole('button', { name: `Save ${r.name}` })).toBeNull());
  });

  it('the pop-up opens with the typed number and the days to take out ticked', async () => {
    open({ number: 'paidLeave', wanted: 1, start: 'edit' });
    expect(await screen.findByLabelText('New number for Paid leave')).toHaveValue(1);
    expect(screen.getByText(/2 days to take out: 2 ticked/)).toBeInTheDocument();
  });

  const inRow = FX.daily.rows.find((x) => x.status !== 'off' && x.firstIn)!;
  const dailyView = () => {
    const onSaved = jest.fn();
    withQuery(<AttendanceDaily data={FX.daily} onPrev={noop} onNext={noop} filtered={false} onEdit={jest.fn()} onSaved={onSaved} />);
    return onSaved;
  };

  it('Daily register: a new time is saved as a day worked, and only the changed time is sent', async () => {
    const onSaved = dailyView();
    dbl(screen.getByRole('button', { name: `${inRow.name}: first in` }));
    const save = screen.getByRole('button', { name: `Save ${inRow.name}` });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText(`${inRow.name}: first in`), { target: { value: '07:41' } });
    fireEvent.click(save);
    await waitFor(() => expect(sent().slice(0, 2)).toEqual([`/hr-analytics/register-edit/${encodeURIComponent(inRow.personId)}`, { dates: [FX.daily.date], to: 'PRESENT', in: '07:41', reason: 'Changed in the register' }]));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('Daily register: the status is picked from a list, without times for leave', async () => {
    dailyView();
    const row = screen.getByRole('button', { name: `Actions for ${inRow.name}` }).closest('tr')!;
    fireEvent.doubleClick(row.children[3]);
    fireEvent.click(screen.getByRole('button', { name: `${inRow.name}: status` }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Paid leave' }));
    expect(screen.queryByLabelText(`${inRow.name}: first in`)?.tagName).not.toBe('INPUT');
    fireEvent.click(screen.getByRole('button', { name: `Save ${inRow.name}` }));
    await waitFor(() => expect(sent()[1]).toEqual({ dates: [FX.daily.date], to: 'LEAVE', reason: 'Changed in the register' }));
  });
});
