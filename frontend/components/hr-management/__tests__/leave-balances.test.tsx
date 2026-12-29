// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { LeaveBalances, differs } from '../attendance/leave-balances';
import { PersonHistoryDialog } from '../attendance/leave-balance-history';
import { ImportChoice } from '../attendance/import-choice';
import { LeaveBalanceImportDialog } from '../attendance/leave-balance-import-dialog';
import type { BalanceSheetReading, LeaveBalanceLine, LeaveBalancesData } from '../attendance/leave-balances-api';

const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const put = api.put as jest.Mock;
const patch = api.patch as jest.Mock;
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

// Synthetic people only.
const line = (over: Partial<LeaveBalanceLine>): LeaveBalanceLine => ({
  userId: 'u1', name: 'Test One', employeeId: 'E1', department: 'Ops', joinedOn: '2020-01-01', leftOn: null,
  kind: 'POLICY', days: 14, asOfDate: null, source: 'POLICY', note: null, updatedOn: null, updatedBy: null,
  used: 3, waiting: 1, left: 11, policyDays: 14, proRataYear: 14, proRataToDate: 9.5, ...over,
});
const DATA = (change: boolean): LeaveBalancesData => ({
  year: 2026, label: 'FY 26–27', from: '2026-04-01', to: '2027-03-31', today: '2026-12-09', years: [2027, 2026, 2025, 2024],
  departments: [{ id: 'd1', label: 'Ops' }], can: { change },
  lines: [
    line({}),
    line({ userId: 'u2', name: 'Test Two', joinedOn: '2026-10-01', proRataYear: 7, proRataToDate: 2.5 }),
    line({ userId: 'u3', name: 'Test Three', kind: 'LEFT_ON_DATE', days: 2, asOfDate: '2026-11-30', source: 'SHEET', updatedOn: '2026-12-08T10:00:00Z', updatedBy: 'Test Admin', used: 4, left: -2 }),
  ],
});

beforeEach(() => jest.clearAllMocks());

const RULED = (): LeaveBalancesData => ({
  ...DATA(true),
  ruled: true,
  lines: [
    line({ rules: { given: '14', used: '5.33', left: '8.67', salary: '0', pools: [{ name: 'Casual', left: '6.67' }, { name: 'Emergency', left: '2' }], recordedThrough: '2026-12-24', check: { sheet: '9 left on 30 Nov 2026', apex: '8.67', difference: '-0.33' } } }),
    line({ userId: 'u2', name: 'Test Two', rules: { given: '14', used: '14', left: '0', salary: '6.83', pools: [], recordedThrough: null, check: null } }),
  ],
});
const RECORD = {
  active: true, year: 2026, from: '2026-04-01', to: '2027-03-31', person: { id: 'u1', name: 'Test One', employeeId: 'E1', intern: false, joinedOn: null },
  totals: { given: '14', adjusted: '0', lapsed: '0', used: '0.5', left: '13.5', unpaid: '0' },
  pools: { casual: { given: '12', used: '0.5', left: '11.5' }, emergency: { given: '2', used: '0', left: '2' } },
  credits: [{ date: '2026-04-01', kind: 'CREDIT', pool: 'CASUAL', amount: '12', reason: null }],
  days: [{ date: '2026-04-03', status: 'PRESENT', punchInAt: '2026-04-03T05:15:00.000Z', punchOutAt: '2026-04-03T14:20:00.000Z', decidedBy: 'RULES', leaveType: null, needsReview: false, reasons: [{ label: 'Arrived after 10:30 AM', amount: '0.5' }], cut: '0.5', leave: '0.5', salary: '0' }],
};

describe('Leave balances worked out by the attendance rules', () => {
  it('shows HR\'s figure, the day it was counted, and a balance below 0 as it is', async () => {
    const data = RULED();
    data.lines = [line({ left: -6.5, rules: { given: '-6.5', used: '0', left: '-6.5', salary: '0.5', pools: [], recordedThrough: '2026-12-24', check: null, startsFrom: { date: '2026-11-30', left: '-6.5' } }, internFrom: '2019-04-13' })];
    get.mockResolvedValue(data);
    withQuery(<LeaveBalances onToast={() => undefined} />);
    const row = (await screen.findByText('Test One')).closest('tr')!;
    expect(within(row).getByTitle("HR's sheet: -6.5 left on 30 Nov 2026. Leave after that day counts against it.")).toHaveTextContent('-6.5');
    // This sheet gave no totals: Given and Used say from when they count.
    expect(within(row).getAllByText('since 30 Nov 2026')).toHaveLength(2);
    expect(within(row).getByText('Intern from 13 Apr 2019')).toBeInTheDocument();
  });

  it('keeps people who left out of the list, under Left', async () => {
    const data = RULED();
    data.lines.push(line({ userId: 'u9', name: 'Test Gone', hasLeft: true, rules: { ...data.lines[1].rules!, salary: '3' } }));
    get.mockResolvedValue(data);
    withQuery(<LeaveBalances onToast={() => undefined} />);
    await screen.findByText('Test One');
    expect(screen.queryByText('Test Gone')).toBeNull();
    expect(screen.getByRole('button', { name: 'Active · 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salary cut · 1' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Left · 1' }));
    expect(screen.getByText('Test Gone')).toBeInTheDocument();
    expect(screen.queryByText('Test One')).toBeNull();
  });

  it('shows exact amounts and the salary cut under the agreed column names; no balance can be typed over', async () => {
    get.mockResolvedValue(RULED());
    withQuery(<LeaveBalances onToast={() => undefined} />);
    const one = (await screen.findByText('Test One')).closest('tr')!;
    expect(within(one).getByText('8.67')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Employee', 'Joined Date', 'Given', 'Used', 'Pending Approvals', 'Balance', 'Salary Cut']);
    expect(within(one).getByText('01 Jan 2020')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Differs from sheet/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Change Test One/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Salary cut · 1/ }));
    expect(screen.queryByText('Test One')).toBeNull();
    expect(screen.getByText('6.83')).toBeInTheDocument();
  });

  it('the leave record names the rule and the India time of each cut, and takes a change with a reason', async () => {
    get.mockImplementation((url: string) => Promise.resolve(url.includes('/ledger/') ? RECORD : RULED()));
    post.mockResolvedValue({ ok: true });
    withQuery(<LeaveBalances onToast={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: "Test One's leave record" }));
    expect(await screen.findByText('Arrived after 10:30 AM (0.5)')).toBeInTheDocument();
    expect(screen.getByText('10:45 to 19:50')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add or take leave' }));
    fireEvent.change(screen.getByLabelText('Days'), { target: { value: '0.5' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Checked with HR' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/attendance/rules/ledger/u1/adjustments', { year: 2026, pool: 'CASUAL', days: '0.5', reason: 'Checked with HR' }));
  });
});

describe('Typing over the numbers of a row (HR and admins)', () => {
  const REQ = (id: string, over = {}) => ({ id, kind: 'lv', personId: 'u1', name: 'Test One', employeeCode: 'E1', role: 'EMPLOYEE', department: 'Ops', raisedOn: '2026-12-20', forLabel: `${id} Dec`, what: 'Paid leave · 1 day', reason: 'Family', recorded: null, requested: null, state: 'p', waitingDays: 9, decidedBy: null, decidedAt: null, canDecide: true, ...over });
  const show = async (requests: unknown[] = []) => {
    const data = RULED();
    data.can.edit = true;
    get.mockImplementation((url: string) => Promise.resolve(url.includes('requests') ? { rows: requests } : url.includes('absent') ? { open: [] } : data));
    post.mockResolvedValue({ ok: true });
    patch.mockResolvedValue({});
    const toast = jest.fn();
    withQuery(<LeaveBalances onToast={toast} />);
    return { toast, row: (await screen.findByText('Test One')).closest('tr')! };
  };
  const cell = (what: string) => screen.getByRole('button', { name: `Edit Test One: ${what}` });
  const box = (what: string) => screen.getByLabelText(`Test One: ${what}`) as HTMLInputElement;
  const save = () => screen.getByRole('button', { name: 'Save Test One' });

  it('a double click opens the number, one click does not; Save appears in Action and saves it', async () => {
    const { toast, row } = await show();
    fireEvent.click(cell('Balance'), { detail: 1 });
    expect(screen.queryByRole('button', { name: 'Save Test One' })).toBeNull();
    fireEvent.doubleClick(cell('Balance'));
    expect(within(row).queryByRole('button', { name: 'Actions for Test One' })).toBeNull();
    expect(save()).toBeDisabled();
    fireEvent.change(box('Balance, in days'), { target: { value: '10' } });
    // Used follows: 14 given, 10 left.
    expect(cell('Used')).toHaveTextContent('4');
    fireEvent.click(save());
    await waitFor(() => expect(post).toHaveBeenCalledWith('/attendance/rules/ledger/u1/numbers', { year: 2026, left: '10' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Test One: Balance saved'));
    expect(patch).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Actions for Test One' })).toBeInTheDocument();
  });

  it('Edit in the menu opens every column; Given and Used move the Balance; the joined date goes to the profile', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Test One' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    fireEvent.change(box('Given, in days'), { target: { value: '16' } });
    fireEvent.change(box('Used, in days'), { target: { value: '6.33' } });
    expect(box('Balance, in days').value).toBe('9.67');
    fireEvent.change(box('Salary Cut, in days'), { target: { value: '1.5' } });
    fireEvent.change(box('Joined Date'), { target: { value: '2020-02-01' } });
    fireEvent.keyDown(box('Used, in days'), { key: 'Enter' });
    await waitFor(() => expect(post).toHaveBeenCalledWith('/attendance/rules/ledger/u1/numbers', { year: 2026, given: '16', used: '6.33', salary: '1.5' }));
    expect(patch).toHaveBeenCalledWith('/users/u1/profile', { joiningDate: '2020-02-01' });
  });

  it('a wrong number cannot be saved, a refusal is shown in the row, and Escape puts everything back', async () => {
    await show();
    fireEvent.doubleClick(cell('Used'));
    fireEvent.change(box('Used, in days'), { target: { value: '-2' } });
    expect(save()).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Write Used in days');
    fireEvent.change(box('Used, in days'), { target: { value: '2' } });
    post.mockRejectedValue({ response: { status: 403, data: { message: 'You cannot change your own leave. Ask another HR person or an Admin.' } } });
    fireEvent.click(save());
    expect(await screen.findByText(/You cannot change your own leave/)).toBeInTheDocument();
    fireEvent.keyDown(box('Used, in days'), { key: 'Escape' });
    expect(cell('Used')).toHaveTextContent('5.33');
  });

  it('Pending Approvals lists each request with Approve and Reject, and links to the request', async () => {
    await show([REQ('r1'), REQ('r2', { kind: 'cor', what: 'Missing punch' }), REQ('r3', { personId: 'u2' })]);
    fireEvent.click(await screen.findByRole('button', { name: 'Test One: pending approvals' }));
    const box = screen.getByRole('dialog', { name: 'Pending approvals · Test One' });
    expect(within(box).getAllByRole('listitem')).toHaveLength(2);
    expect(within(box).getAllByRole('link')[1]).toHaveAttribute('href', '/hrms?section=hr-approvals&view=attendance&request=r2');
    fireEvent.click(within(box).getByRole('button', { name: 'Approve Leave, r1 Dec' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Approve request' })).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(JSON.stringify(patch.mock.calls[0])).toMatch(/r1.*APPROVE/);
    expect(await within(box).findByRole('status')).toHaveTextContent('Approved');
    fireEvent.click(within(box).getByRole('button', { name: 'Reject Attendance correction, r2 Dec' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Reason for rejecting/ }), { target: { value: 'Not worked' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Reject request' })).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(JSON.stringify(patch.mock.calls[1])).toMatch(/r2.*REJECT/));
  });
});

describe('Leave balances view', () => {
  it('lists everyone with allowed, used, waiting and left; pro rata stays hidden for now', async () => {
    get.mockResolvedValue(DATA(true));
    withQuery(<LeaveBalances onToast={() => undefined} />);
    await screen.findByRole('heading', { name: /^Leave balances/ });
    expect(get).toHaveBeenCalledWith('/leave-balances', expect.objectContaining({ params: {} }));
    expect(screen.queryByText(/Pro rata/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Differs from pro rata/ })).toBeNull();
    const three = screen.getByText('Test Three').closest('tr')!;
    expect(within(three).getByText('0 (2 over)')).toBeInTheDocument();
    expect(within(three).getByText('left on 30 Nov 2026')).toBeInTheDocument();
    expect(within(three).getByText(/Sheet import · 08 Dec 2026/)).toBeInTheDocument();
  });

  it('the show buttons narrow the rows: over balance, from sheet or edit', async () => {
    get.mockResolvedValue(DATA(true));
    withQuery(<LeaveBalances onToast={() => undefined} />);
    await screen.findByText('Test One');
    fireEvent.click(screen.getByRole('button', { name: /From sheet or edit · 1/ }));
    expect(screen.queryByText('Test One')).toBeNull();
    expect(screen.getByText('Test Three')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Over balance · 1/ }));
    expect(screen.getByText('Test Three')).toBeInTheDocument();
    expect(screen.queryByText('Test Two')).toBeNull();
  });

  it('pro rata is switched off, so nothing is flagged against it', () => {
    expect(differs(line({ kind: 'ALLOWED', days: 12, proRataYear: 14 }))).toBe(false);
  });

  it('HR without Admin sees the table but cannot import or change', async () => {
    get.mockResolvedValue(DATA(false));
    withQuery(<LeaveBalances onToast={() => undefined} />);
    await screen.findByText('Test One');
    expect(screen.queryByRole('button', { name: /Change Test One/ })).toBeNull();
  });

  it('no import or download on this page: they are under Import sheet and Export sheet', async () => {
    get.mockResolvedValue(DATA(true));
    withQuery(<LeaveBalances onToast={() => undefined} />);
    await screen.findByText('Test One');
    expect(screen.queryByRole('button', { name: /import|download/i })).toBeNull();
  });

  it('Admin changes one balance; Save needs a reason', async () => {
    get.mockResolvedValue(DATA(true));
    put.mockResolvedValue({ ok: true });
    const toast = jest.fn();
    withQuery(<LeaveBalances onToast={toast} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Test One' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText('Days allowed for the year'), { target: { value: '16' } });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Why'), { target: { value: 'Carried forward' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Test One's leave balance saved"));
    expect(put).toHaveBeenCalledWith('/leave-balances/u1', { year: 2026, kind: 'ALLOWED', days: 16, asOfDate: undefined, note: 'Carried forward' });
  });
});

const READING: BalanceSheetReading = {
  fileName: 'balances.xlsx', sheets: [{ name: 'Leave', rows: 5 }], sheet: 'Leave', headerRow: 2, headerFound: true, topRows: [{ index: 2, text: 'Emp Code · Name · Balance' }], ledger: null,
  columns: [
    { index: 0, heading: 'Emp Code', field: 'employeeId', samples: ['E1'] },
    { index: 1, heading: 'Name', field: 'employeeName', samples: ['Test One'] },
    { index: 2, heading: 'Balance', field: 'left', samples: ['11'] },
  ],
  year: 2026, yearLabel: 'FY 26–27', from: '2026-04-01', to: '2027-03-31', asOfDate: '2026-11-30', saves: 'LEFT_ON_DATE', policyDays: 14, missing: [],
  counts: { rows: 3, change: 1, same: 0, problems: 2 },
  lines: [
    { row: 3, sheetName: 'Test One', sheetId: 'E1', allowed: null, left: 11, used: null, userId: 'u1', name: 'Test One', employeeId: 'E1', how: 'id', candidates: [], before: '14 (leave policy)', after: '11 left on 2026-11-30', status: 'CHANGE', problem: null },
    { row: 4, sheetName: 'Nobody Synthetic', sheetId: '', allowed: null, left: 5, used: null, userId: null, name: null, employeeId: null, how: 'none', candidates: [], before: '—', after: null, status: 'PROBLEM', problem: 'No one in Apex has this name or Employee ID. Pick who it is, or leave it out.' },
    { row: 5, sheetName: 'Total', sheetId: '', allowed: null, left: 16, used: null, userId: null, name: null, employeeId: null, how: 'none', candidates: [], before: '—', after: null, status: 'PROBLEM', problem: 'A total line, not a person.' },
  ],
  people: [{ id: 'u2', name: 'Test Two', employeeId: 'E2' }],
};
const pickFile = () => fireEvent.change(screen.getByLabelText('Leave balance file'), { target: { files: [new File(['x'], 'balances.xlsx')] } });

describe('Import sheet asks which sheet', () => {
  it('attendance or leave balances; Escape closes', () => {
    const pick = jest.fn();
    const close = jest.fn();
    render(<ImportChoice onPick={pick} onClose={close} />);
    fireEvent.click(screen.getByRole('button', { name: /Import attendance sheet/ }));
    fireEvent.click(screen.getByRole('button', { name: /Import leave balance sheet/ }));
    expect(pick.mock.calls).toEqual([['attendance'], ['balances']]);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('A person whose balance in Apex differs from the sheet', () => {
  const TWO: BalanceSheetReading = {
    ...READING,
    counts: { rows: 2, change: 2, same: 0, kept: 0, problems: 0 },
    lines: [
      { ...READING.lines[0], before: '6.5 left on 31 Oct 2026', twoAnswers: true, beforeFrom: { source: 'MANUAL', by: 'Test Admin', at: '2026-12-08T10:00:00.000Z' } },
      { ...READING.lines[0], row: 6, userId: 'u2', name: 'Test Two', employeeId: 'E2' },
    ],
  };
  const KEPT: BalanceSheetReading = { ...TWO, counts: { ...TWO.counts, change: 1, kept: 1 }, lines: [{ ...TWO.lines[0], status: 'KEPT' }, TWO.lines[1]] };
  const setupSent = (call: number) => JSON.parse(String((post.mock.calls[call][1] as FormData).get('setup')));

  it('is chosen in the pop-up before Import; the system side is kept, the rest is imported', async () => {
    post.mockResolvedValueOnce(TWO).mockResolvedValueOnce(KEPT).mockResolvedValueOnce({ alreadyImported: false, ...KEPT.counts, changed: 1, lines: KEPT.lines });
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    pickFile();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose for 1 person' }));
    expect(screen.queryByRole('button', { name: /^Import \d/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Apply this' })).toBeDisabled();
    expect(screen.queryByRole('radio', { name: /Test Two/ })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'System data, Test One, E1: 6.5 left on 31 Oct 2026, Edited, 08 Dec 2026, by Test Admin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply this' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Import 1 balance' }));
    expect(setupSent(1).keep).toEqual([3]);
    await screen.findByText('Leave balances imported');
    expect(post.mock.calls[2][0]).toBe('/leave-balances/import');
    expect(setupSent(2).keep).toEqual([3]);
    expect(screen.getByText('Kept the system data (1)')).toBeInTheDocument();
  });

  it('another column is another balance, so the choice is asked again', async () => {
    post.mockResolvedValueOnce(TWO).mockResolvedValueOnce(KEPT).mockResolvedValue(TWO);
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    pickFile();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose for 1 person' }));
    fireEvent.click(screen.getByRole('radio', { name: /^System data/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply this' }));
    await screen.findByRole('button', { name: 'Import 1 balance' });
    fireEvent.change(screen.getByLabelText('Balance counted on'), { target: { value: '2026-10-31' } });
    expect(await screen.findByRole('button', { name: 'Choose for 1 person' })).toBeInTheDocument();
    expect(setupSent(2).keep).toEqual([]);
  });
});

describe('Import leave balance sheet', () => {
  it('reads the file, shows before → after and what needs HR, and imports at once', async () => {
    post.mockResolvedValueOnce(READING).mockResolvedValueOnce({ alreadyImported: false, rows: 3, change: 1, same: 0, problems: 2, changed: 1, lines: READING.lines });
    const done = jest.fn();
    withQuery(<LeaveBalanceImportDialog years={[2026, 2025]} onClose={() => undefined} onDone={done} />);
    pickFile();
    await screen.findByText('Will change (1)');
    expect(post).toHaveBeenCalledWith('/leave-balances/import/read', expect.any(FormData), expect.anything());
    expect(screen.getByText('11 left on 2026-11-30')).toBeInTheDocument();
    expect(screen.getByText('A total line, not a person.')).toBeInTheDocument();
    // A person can be picked for the unknown name, not for the total line.
    expect(screen.getAllByLabelText(/Who is row/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 balance' }));
    await screen.findByText('Leave balances imported');
    const sent = post.mock.calls[1][1] as FormData;
    expect(JSON.parse(String(sent.get('setup')))).toMatchObject({ year: 2026, asOfDate: '2026-11-30', columns: { '0': 'employeeId', '1': 'employeeName', '2': 'left' } });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(done).toHaveBeenCalledWith('Leave balances updated for 1 person');
  });

  it('a sheet without a counted-on day waits for HR to pick it', async () => {
    post.mockResolvedValueOnce({ ...READING, dateFound: false, asOfDate: '2026-12-29' }).mockResolvedValueOnce({ ...READING, dateFound: true });
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    pickFile();
    expect(await screen.findByText('The sheet does not say which day the balance was counted on.')).toBeInTheDocument();
    expect(screen.getByLabelText('Balance counted on')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Import 1 balance' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Balance counted on'), { target: { value: '2026-11-30' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Import 1 balance' })).toBeEnabled());
    expect(JSON.parse(String((post.mock.calls[1][1] as FormData).get('setup'))).asOfDate).toBe('2026-11-30');
  });

  it('changing a column reads the sheet again with the change; nothing saved', async () => {
    post.mockResolvedValue(READING);
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    pickFile();
    await screen.findByText('Will change (1)');
    fireEvent.click(screen.getByText("Columns (3 used of 3)"));
    fireEvent.click(screen.getByRole('button', { name: 'What "Balance" holds' }));
    fireEvent.click(screen.getByRole('option', { name: 'Leave given for the year' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post.mock.calls[1][0]).toBe('/leave-balances/import/read');
    expect(JSON.parse(String((post.mock.calls[1][1] as FormData).get('setup'))).columns['2']).toBe('allowed');
  });

  it('a sheet already imported says when and by whom', async () => {
    post.mockResolvedValueOnce(READING).mockResolvedValueOnce({ alreadyImported: true, importedAt: '2026-12-08T09:00:00Z', importedByName: 'Test Admin', rows: 3, change: 1, same: 0, problems: 2, changed: 0, lines: READING.lines });
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    pickFile();
    fireEvent.click(await screen.findByRole('button', { name: 'Import 1 balance' }));
    expect(await screen.findByText('This exact sheet was already imported on 08 Dec 2026 by Test Admin.')).toBeInTheDocument();
  });
});

describe('Leave import: Excel, CSV or JSON from an AI', () => {
  afterEach(() => get.mockReset());
  const PROMPTS = { xlsx: 'EXCEL LEAVE PROMPT', csv: 'CSV LEAVE PROMPT', json: 'JSON LEAVE PROMPT' };

  it('three formats, each with Download template and Copy prompt; prompts never shown; JSON accepted', async () => {
    get.mockImplementation((url: string) => Promise.resolve(url.endsWith('prompts') ? PROMPTS : new Blob(['x'])));
    Object.assign(URL, { createObjectURL: jest.fn(() => 'blob:x'), revokeObjectURL: jest.fn() });
    const writeText = jest.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    for (const f of ['Excel', 'CSV', 'JSON']) {
      expect(screen.getByRole('button', { name: `Download ${f} template` })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `Copy ${f} prompt` })).toBeInTheDocument();
    }
    await waitFor(() => expect(get).toHaveBeenCalledWith('/leave-balances/import/prompts'));
    expect(screen.queryByText(/LEAVE PROMPT/)).toBeNull();
    expect((screen.getByLabelText('Leave balance file') as HTMLInputElement).accept).toBe('.xlsx,.csv,.json');
    fireEvent.click(screen.getByRole('button', { name: 'Copy JSON prompt' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('JSON LEAVE PROMPT'));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV template' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/leave-balances/import/template.csv', { responseType: 'blob' }));
  });

  it('a file whose balances are all already in Apex says Nothing to import, and the button is off', async () => {
    post.mockResolvedValueOnce({ ...READING, counts: { rows: 2, change: 0, same: 2, problems: 0 }, lines: READING.lines.slice(0, 1).map((l) => ({ ...l, status: 'SAME' })) });
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    pickFile();
    expect(await screen.findByText(/Nothing to import: every balance/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nothing to import' })).toBeDisabled();
  });

  it('lists the doubts the AI wrote down; they are not imported', async () => {
    post.mockResolvedValueOnce({ ...READING, issueCount: 1, issues: [{ sheet: 'Leave and Ledger', row: '40', problem: 'Total row' }] });
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    pickFile();
    expect(await screen.findByText(/Doubts the AI listed \(1\)/)).toBeInTheDocument();
    expect(screen.getByText('Leave and Ledger row 40: Total row')).toBeInTheDocument();
  });
});

describe('Month-by-month sheet', () => {
  const LEDGER: BalanceSheetReading = {
    ...READING,
    ledger: { month: '2026-11', label: 'Nov 2026', months: [{ month: '2026-11', label: 'Nov 2026', rows: 2 }, { month: '2026-10', label: 'Oct 2026', rows: 2 }], otherRows: 2 },
    lines: [{ ...READING.lines[0], sheetId: 'E1_A', note: 'E1_A read as E1.' }],
    counts: { rows: 1, change: 1, same: 0, problems: 0 },
  };

  it('uses the latest month, says so, and picking another month reads again from that month', async () => {
    post.mockResolvedValue(LEDGER);
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    pickFile();
    await screen.findByText(/One row per person per month: Apex uses Nov 2026/);
    expect(screen.getByText(/E1_A read as E1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Month' }));
    fireEvent.click(screen.getByRole('option', { name: 'Oct 2026' }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    const setup = JSON.parse(String((post.mock.calls[1][1] as FormData).get('setup')));
    expect(setup.month).toBe('2026-10');
    // The day and year follow the month picked.
    expect(setup.asOfDate).toBeUndefined();
    expect(setup.year).toBeUndefined();
  });

  it('no heading row found: says so, nothing can be imported until HR picks the row', async () => {
    post.mockResolvedValue({ ...READING, headerFound: false, headerRow: 0, topRows: [{ index: 0, text: 'OWN0027 · Aniket' }, { index: 1, text: 'Emp Code · Name · Balance' }], missing: ['Apex could not find the row with the headings. Pick it under Columns.'] });
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    pickFile();
    await screen.findByText('Apex could not find the row with the headings. Pick it under Columns.');
    expect(screen.queryByText(/Will change/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Row with the headings' }));
    fireEvent.click(screen.getByRole('option', { name: /Row 2: Emp Code/ }));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    const setup = JSON.parse(String((post.mock.calls[1][1] as FormData).get('setup')));
    expect(setup.headerRow).toBe(1);
    expect(setup.columns).toBeUndefined();
  });
});

describe('Leave balance history', () => {
  const IMPORT = { id: 'imp1', fileName: 'nov-balances.xlsx', at: '2026-12-08T10:30:00.000Z', by: 'Test Admin', saves: 'LEFT_ON_DATE', asOfDate: '2026-11-30', changed: 2, same: 1, problems: 1, undone: null };

  it('only people with a sheet or edited balance have a History link', async () => {
    get.mockResolvedValue(DATA(true));
    withQuery(<LeaveBalances onToast={() => undefined} />);
    await screen.findByText('Test Three');
    expect(screen.getByRole('button', { name: "Test Three's balance history" })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Test One's balance history" })).toBeNull();
  });

  it('the import window lists earlier imports; Undo asks first, then puts the balances back', async () => {
    get.mockResolvedValue({ year: 2026, can: { undo: true }, imports: [IMPORT] });
    post.mockResolvedValue({ restored: 2, skipped: 0 });
    const toast = jest.fn();
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={toast} />);
    await screen.findByText('nov-balances.xlsx');
    expect(get).toHaveBeenCalledWith('/leave-balances/imports');
    expect(screen.getByText(/2 updated · 1 already the same · 1 not saved/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Undo import' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Import undone: 2 balances put back'));
    expect(post).toHaveBeenCalledWith('/leave-balances/imports/imp1/undo');
  });

  it('an undone import says so; HR without Admin sees no Undo', async () => {
    get.mockResolvedValue({ year: 2026, can: { undo: false }, imports: [IMPORT, { ...IMPORT, id: 'imp0', fileName: 'old.xlsx', undone: { at: '2026-12-08T11:00:00.000Z', by: 'Test Admin', restored: 2, skipped: 1 } }] });
    withQuery(<LeaveBalanceImportDialog years={[2026]} onClose={() => undefined} onDone={() => undefined} />);
    await screen.findByText('old.xlsx');
    expect(screen.getByText(/Undone 08 Dec 2026, 16:30 by Test Admin · 1 kept/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('one person: now, then every earlier value, then the policy', async () => {
    get.mockResolvedValue({ year: 2026, entries: [
      { now: true, kind: 'ALLOWED', days: 16, asOfDate: null, source: 'MANUAL', note: 'Carried forward', by: 'Test Admin', at: '2026-12-09T09:00:00.000Z' },
      { now: false, kind: 'LEFT_ON_DATE', days: 6.5, asOfDate: '2026-11-30', source: 'SHEET', note: 'Sheet import: nov.xlsx', by: 'Test HR', at: '2026-12-08T10:30:00.000Z' },
    ] });
    withQuery(<PersonHistoryDialog userId="u3" name="Test Three" year={2026} label="FY 26–27" onClose={() => undefined} />);
    await screen.findByText('16 for the year');
    expect(get).toHaveBeenCalledWith('/leave-balances/u3/history', { params: { year: 2026 } });
    expect(screen.getByText('Now')).toBeInTheDocument();
    expect(screen.getByText('Carried forward')).toBeInTheDocument();
    expect(screen.getByText('6.5 left on 30 Nov 2026')).toBeInTheDocument();
    expect(screen.getByText(/Before that: the leave policy/)).toBeInTheDocument();
  });
});

describe('Absent days to check, inside Leave balances', () => {
  it('a button with the count opens the list in place of the balances; clicking again goes back', async () => {
    get.mockImplementation((url: string) => Promise.resolve(url.includes('absent-days')
      ? { startsAfter: '2026-11-30', today: '2026-12-14', can: { decide: true }, open: [{ userId: 'u9', name: 'Test Nine', employeeId: 'E9', department: null, date: '2026-12-04', status: 'ABSENT', why: 'No punch on a working day', paidLeft: 3, blocked: null }], answered: [] }
      : DATA(true)));
    withQuery(<LeaveBalances onToast={() => undefined} />);
    const button = await screen.findByRole('button', { name: 'Absent days to check · 1' });
    expect(screen.getByText('Test One')).toBeInTheDocument();
    fireEvent.click(button);
    expect(await screen.findByText('Test Nine')).toBeInTheDocument();
    expect(screen.queryByText('Test One')).toBeNull();
    expect(screen.getByText('Absent days after 30 Nov 2026, the last imported data')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Absent days to check · 1' }));
    expect(await screen.findByText('Test One')).toBeInTheDocument();
  });
});
