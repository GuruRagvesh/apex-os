// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as people-list.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AttendanceDaily } from '../attendance/attendance-daily';
import { AttendanceMonthly } from '../attendance/attendance-monthly';
import { AttendanceRequests } from '../attendance/attendance-requests';
import { AttendanceKpis } from '../attendance/attendance-kpis';
import { TipProvider } from '../people/people-ui';
import { DatePicker, capRange } from '../people/people-tab';
import { ATTENDANCE_DESIGN_FIXTURE as FX } from '../attendance/attendance-design-fixture';
import { OtherApprovals } from '../attendance/attendance-other-approvals';
import type { UnifiedReviewItem } from '../../attendance/review-queue-api';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const noop = () => undefined;
const daily = (over = {}) => render(<AttendanceDaily data={{ ...FX.daily, ...over }} onPrev={noop} onNext={noop} filtered={false} />);

describe('Attendance daily register', () => {
  it('never shows a PDF button', () => {
    daily();
    expect(screen.queryByText(/pdf/i)).not.toBeInTheDocument();
  });

  it('has no work-from-home tile and no "Where" column', () => {
    daily();
    expect(screen.queryByText(/work from home/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Where' })).not.toBeInTheDocument();
  });

  it('one line of cards: missing punch-in and punch-out share one, corrections open requests; other lines only with someone in them', () => {
    const ids = FX.daily.rows.map((r) => r.personId);
    const names = FX.daily.rows.map((r) => r.name);
    const onCorrections = jest.fn();
    const attention = {
      title: 'Needs attention' as const,
      lines: [
        { key: 'notRecorded' as const, label: 'No record yet', count: 2, personIds: ['x1', 'x2'], names: ['Example One', 'Example Two'] },
        { key: 'needsReview' as const, label: 'Needs review', count: 1, personIds: [ids[0]], names: [] },
        { key: 'missingOut' as const, label: 'Missing punch-out', count: 0, personIds: [], names: [] },
        { key: 'missingPunch' as const, label: 'Missing punch', count: 1, personIds: [ids[1]], names: [] },
        { key: 'outsideGeofence' as const, label: 'Outside geofence', count: 0, personIds: [], names: [] },
        { key: 'corrections' as const, label: 'Corrections waiting', count: 3, personIds: [], names: [] },
        { key: 'setup' as const, label: 'Setup incomplete', count: null, personIds: [], names: [] },
      ],
    };
    render(<AttendanceDaily data={{ ...FX.daily, attention }} onPrev={noop} onNext={noop} filtered={false} onCorrections={onCorrections} />);
    const panel = screen.getByRole('region', { name: 'Needs attention' });
    // Setup incomplete is gone (owner); lines at 0, and lines with a card, are not repeated.
    expect(screen.queryByText('Setup incomplete')).not.toBeInTheDocument();
    expect(within(panel).getAllByRole('button')).toHaveLength(2);

    const missing = screen.getByRole('group', { name: 'Missing punch' });
    expect(within(missing).getByRole('button', { name: /^Missing punch-out: \d+$/ })).toBeInTheDocument();
    fireEvent.click(within(missing).getByRole('button', { name: 'Missing punch-in: 1' }));
    expect(within(screen.getAllByRole('rowgroup')[1]).getByText(names[1])).toBeInTheDocument();
    expect(within(screen.getAllByRole('rowgroup')[1]).queryByText(names[0])).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: /needs review/i }));
    const body = screen.getAllByRole('rowgroup')[1];
    expect(within(body).getAllByRole('row')).toHaveLength(2); // the person, and the footer line
    expect(within(body).getByText(names[0])).toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: /needs review/i }));
    expect(within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')).toHaveLength(ids.length + 1);

    fireEvent.click(within(panel).getByRole('button', { name: /no record yet/i }));
    expect(screen.getByText('No record yet: Example One, Example Two')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /corrections waiting/i }));
    expect(onCorrections).toHaveBeenCalledTimes(1);
  });

  it('nothing else to look at: only the cards', () => {
    daily();
    expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull();
    expect(screen.getByText('Corrections waiting')).toBeInTheDocument();
  });

  it('a day without records still says who has none and what waits', () => {
    const lines = FX.daily.attention.lines.map((l) => (l.key === 'corrections' ? { ...l, count: 4 } : l));
    daily({ processed: false, attention: { title: 'Your actions', lines } });
    expect(within(screen.getByRole('region', { name: 'Your actions' })).getByText('Corrections waiting')).toBeInTheDocument();
  });

  it('says "No processed days yet" instead of zeros when there are no records', () => {
    daily({ processed: false });
    expect(screen.getByText('No processed days yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('Attendance monthly register', () => {
  it('has no "of which WFH" column, and payable days show "—", not a number', () => {
    render(<AttendanceMonthly data={FX.monthly} onPrev={noop} onNext={noop} canPrev filtered={false} target={90} />);
    expect(screen.queryByRole('columnheader', { name: /wfh/i })).not.toBeInTheDocument();
    const firstRow = screen.getAllByRole('row')[1];
    const cells = within(firstRow).getAllByRole('cell');
    expect(cells[cells.length - 2]).toHaveTextContent('—');
    expect(cells[cells.length - 1]).toHaveTextContent('—');
  });
});

describe('Attendance requests', () => {
  const q = { state: 'p' as const, kind: 'all' as const, within: 'all' as const, people: 'all' as const };
  const own = { ...FX.requests.rows[0], id: 'own-1', name: 'Self Person', canDecide: false };
  const data = { ...FX.requests, rows: [own, ...FX.requests.rows] };

  it('shows no Approve/Reject on your own request, no Transfer without the transfer action, and no test-entry anywhere', () => {
    render(<AttendanceRequests data={data} q={q} setQ={noop} decide={jest.fn()} alertDays={3} />);
    const row = screen.getByText('Self Person').closest('tr')!;
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    expect(within(row).getByText(/your own request/i)).toBeInTheDocument();
    expect(screen.queryByText(/transfer/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/test entry/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /work from home/i })).not.toBeInTheDocument();
  });

  it('rejecting a correction needs a reason; the decision goes to the decide callback', async () => {
    const decide = jest.fn().mockResolvedValue(undefined);
    render(<AttendanceRequests data={data} q={q} setQ={noop} decide={decide} alertDays={3} />);
    const cor = FX.requests.rows.find((r) => r.kind === 'cor')!;
    const row = screen.getAllByText(cor.name)[0].closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Please give a reason.');
    expect(decide).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'No punch on the device.' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith(expect.objectContaining({ id: cor.id }), 'no', 'No punch on the device.', undefined));
  });

  it('shows the server message when a decision is refused', async () => {
    const refused = Object.assign(new Error('This request is not awaiting its approver'), { status: 403 });
    const decide = jest.fn().mockRejectedValue(refused);
    render(<AttendanceRequests data={data} q={q} setQ={noop} decide={decide} alertDays={3} />);
    const lv = FX.requests.rows.find((r) => r.kind === 'lv')!;
    const row = screen.getAllByText(lv.name).map((e) => e.closest('tr')!).find((tr) => within(tr).queryByRole('button', { name: 'Approve' }))!;
    fireEvent.click(within(row).getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/do not take a note/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('This request is not awaiting its approver'));
  });

  const approveCorrection = async (rejection: unknown) => {
    const decide = jest.fn().mockRejectedValue(rejection);
    render(<AttendanceRequests data={data} q={q} setQ={noop} decide={decide} alertDays={3} />);
    const cor = FX.requests.rows.find((r) => r.kind === 'cor' && r.canDecide)!;
    const row = screen.getAllByText(cor.name).map((e) => e.closest('tr')!).find((tr) => within(tr).queryByRole('button', { name: 'Approve' }))!;
    fireEvent.click(within(row).getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    return dialog;
  };

  it('a server failure on approving a correction gets the generic message, not a guessed cause and not "Internal server error"', async () => {
    const dialog = await approveCorrection(Object.assign(new Error('Internal server error'), { status: 500 }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Could not save the decision. Try again.'));
    expect(within(dialog).queryByText(/internal server error/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/attendance setup/i)).not.toBeInTheDocument();
  });

  it('a day that cannot be made official (409 ATTENDANCE_NOT_OFFICIAL) is explained in plain words, with the person and the day', async () => {
    const cor = FX.requests.rows.find((r) => r.kind === 'cor' && r.canDecide)!;
    const refusal = Object.assign(new Error('Attendance setup for this employee on 2026-11-04 is incomplete.'), {
      status: 409,
      code: 'ATTENDANCE_NOT_OFFICIAL',
    });
    const dialog = await approveCorrection(refusal);
    await waitFor(() =>
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        `This day can't be decided yet: ${cor.name}'s attendance setup is incomplete for ${cor.forLabel}, or they weren't employed or are exempt. Fix the setup, then decide again.`,
      ),
    );
    // Still pending: the dialog stays open with Approve available to try again after the setup is fixed.
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it('a status correction needs "Status to grant" (Present or Half Day) before it is approved', async () => {
    const decide = jest.fn().mockResolvedValue(undefined);
    const cor = { ...FX.requests.rows.find((r) => r.kind === 'cor')!, id: 'grant-1', name: 'Grant Person', grantsStatus: true, canDecide: true, state: 'p' as const };
    render(<AttendanceRequests data={{ ...FX.requests, rows: [cor] }} q={q} setQ={noop} decide={decide} alertDays={3} />);
    fireEvent.click(within(screen.getByText('Grant Person').closest('tr')!).getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Choose the status to grant.');
    expect(decide).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Half Day' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith(expect.objectContaining({ id: 'grant-1' }), 'ok', '', 'HALF_DAY'));
  });

  it('an ordinary correction shows no status picker', () => {
    const cor = { ...FX.requests.rows.find((r) => r.kind === 'cor')!, id: 'plain-1', name: 'Plain Person', grantsStatus: false, canDecide: true, state: 'p' as const };
    render(<AttendanceRequests data={{ ...FX.requests, rows: [cor] }} q={q} setQ={noop} decide={jest.fn()} alertDays={3} />);
    fireEvent.click(within(screen.getByText('Plain Person').closest('tr')!).getByRole('button', { name: 'Approve' }));
    expect(within(screen.getByRole('dialog')).queryByRole('radio')).not.toBeInTheDocument();
  });

  it('"Transfer to…" lists the reviewers the server offers and transfers to the chosen one', async () => {
    const forward = jest.fn().mockResolvedValue({});
    const candidates = jest.fn().mockResolvedValue({ items: [{ id: 'u-9', employeeId: 'E9', name: 'Ravi Kestrel', role: 'MANAGER', department: { id: 'd', name: 'Ops' } }] });
    const lv = { ...FX.requests.rows.find((r) => r.kind === 'lv')!, id: 'lv-t', name: 'Leave Person', canDecide: true, state: 'p' as const };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AttendanceRequests data={{ ...FX.requests, rows: [lv] }} q={q} setQ={noop} decide={jest.fn()} transfer={{ candidates, forward }} alertDays={3} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Transfer to…' }));
    const dialog = screen.getByRole('dialog');
    expect(candidates).toHaveBeenCalledWith('LEAVE_REQUEST', 'lv-t');
    fireEvent.click(await within(dialog).findByRole('radio'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Transfer' }));
    await waitFor(() => expect(forward).toHaveBeenCalledWith({ requestType: 'LEAVE_REQUEST', id: 'lv-t' }, 'u-9', undefined));
  });

  it('"Other approvals" shows the review-queue list in place of the requests table', () => {
    render(<AttendanceRequests data={FX.requests} q={{ ...q, kind: 'other' }} setQ={noop} decide={jest.fn()} other={<p>OTHER LIST</p>} alertDays={3} />);
    expect(screen.getByText('OTHER LIST')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });
});

describe('Other approvals', () => {
  const item = {
    id: 's-1', applicationId: 'a', requestType: 'SALES_CRM_ACCESS_REQUEST', requestTypeLabel: 'Sales CRM Access', subjectUserId: 'u1',
    employee: { id: 'u1', employeeId: 'E1', name: 'Mira Sample', avatar: null, photoUrl: null, designation: null, role: null, department: { id: 'd', name: 'Sales' } },
    reason: 'Needs pipeline access', requestDate: '2026-12-01T05:00:00.000Z', status: 'PENDING', sourceStatus: 'PENDING', details: {},
    assignedReviewer: null, origin: 'USER', generatedBy: null, requester: null, affectedEmployee: null, requiresApproval: true, reviewActions: ['APPROVE', 'REJECT'],
  } as unknown as UnifiedReviewItem;
  it('offers the actions the server lists; Reject needs a reason and goes to the review queue', async () => {
    const decide = jest.fn().mockResolvedValue({});
    render(<OtherApprovals items={[item]} loading={false} error={null} api={{ decide, review: jest.fn() }} transfer={{ candidates: jest.fn(), forward: jest.fn() }} />);
    expect(screen.getByText('Sales CRM Access')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Transfer to…' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Please give a reason.');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Not needed now' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(decide).toHaveBeenCalledWith(item, 'REJECT', 'Not needed now'));
  });
});

describe('Register clicks, and no files on the registers themselves', () => {
  it('clicking a name in the daily register opens that person', () => {
    const onPick = jest.fn();
    render(<AttendanceDaily data={FX.daily} onPick={onPick} onPrev={noop} onNext={noop} filtered={false} />);
    const first = FX.daily.rows[0];
    fireEvent.click(screen.getByRole('button', { name: `Open ${first.name}'s day` }));
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ personId: first.personId }));
  });

  it('the daily register has no import or download: they are Import sheet and Export sheet', () => {
    daily({ canExport: true });
    expect(screen.queryByRole('link', { name: /import/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /import|download/i })).toBeNull();
  });

  it('Day by day is one button: it opens the days, and pressing it again goes back to the totals', () => {
    render(<AttendanceMonthly data={FX.monthly} onPick={jest.fn()} onPrev={noop} onNext={noop} canPrev filtered={false} target={90} />);
    expect(screen.queryByRole('button', { name: 'Summary' })).toBeNull();
    const button = screen.getByRole('button', { name: 'Day by day' });
    expect(screen.getByRole('columnheader', { name: 'Working days' })).toBeInTheDocument();
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('columnheader', { name: 'Working days' })).toBeNull();
    fireEvent.click(button);
    expect(screen.getByRole('columnheader', { name: 'Working days' })).toBeInTheDocument();
  });

  it('the monthly register has no downloads of its own: they are under Export sheet', () => {
    render(<AttendanceMonthly data={FX.monthly} onPick={jest.fn()} onPrev={noop} onNext={noop} canPrev filtered={false} target={90} />);
    expect(screen.queryByRole('button', { name: /download|csv|zip/i })).toBeNull();
  });
});

describe('Attendance date range: at most 12 months (owner cap, 7 Dec 2026)', () => {
  const range = { range: { today: '2026-12-07', fyStartMonth: 4, earliestMonth: null } };

  it('capRange keeps the last 12 months of a longer range, and leaves shorter ones alone', () => {
    expect(capRange({ from: '2024-01', to: '2026-11' }, 12)).toEqual({ from: '2025-12', to: '2026-11' });
    expect(capRange({ from: '2026-04', to: '2026-11' }, 12)).toEqual({ from: '2026-04', to: '2026-11' });
  });

  it('"All time" becomes "Last 12 months"; a longer custom pick shows a note and applies the last 12', () => {
    const onApply = jest.fn();
    render(<DatePicker data={range} value={{ from: '2026-04', to: '2026-12' }} preset="thisFy" onApply={onApply} maxMonths={12} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(screen.queryByRole('button', { name: /all time/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /last 12 months/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply).toHaveBeenLastCalledWith({ from: '2026-01', to: '2026-12' }, 'all');

    fireEvent.click(screen.getByRole('button', { expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous year' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous year' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apr 2024' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next year' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next year' }));
    fireEvent.click(screen.getByRole('button', { name: 'Nov 2026' }));
    expect(screen.getByRole('note')).toHaveTextContent('Attendance shows at most 12 months');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply).toHaveBeenLastCalledWith({ from: '2025-12', to: '2026-11' }, 'custom');
  });

  it('People keeps "All time" (no limit there)', () => {
    render(<DatePicker data={range} value={{ from: '2026-04', to: '2026-12' }} preset="thisFy" onApply={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByRole('button', { name: /all time/i })).toBeInTheDocument();
  });
});

describe('Attendance KPI cards', () => {
  it('say "No processed days yet" instead of zeros when there are no daily records', () => {
    render(<TipProvider><AttendanceKpis data={{ ...FX.analytics, processed: false }} /></TipProvider>);
    // The figures line is in the card's hover box (16 Dec 2026).
    fireEvent.focus(screen.getByText('On time', { selector: 'div' }).closest('[tabindex]')!);
    expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent('No processed days yet');
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument();
  });

  it('Unresolved attendance is a share of the days people came in, so it never passes 100%', () => {
    const total = { ...FX.analytics.kpis.total, inDays: 2, halfDays: 0, cameIn: 10, missingIn: 1, missingOut: 5 };
    render(<TipProvider><AttendanceKpis data={{ ...FX.analytics, kpis: { ...FX.analytics.kpis, total } }} /></TipProvider>);
    fireEvent.focus(screen.getByText('Unresolved attendance', { selector: 'div' }).closest('[tabindex]')!);
    expect(screen.getByRole('tooltip', { hidden: true })).toHaveTextContent('6 of 10 days');
  });
});
