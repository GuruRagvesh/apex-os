// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as people-list.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AttendanceDaily } from '../attendance/attendance-daily';
import { AttendanceMonthly } from '../attendance/attendance-monthly';
import { AttendanceRequests, NOT_APPLIED_TEXT } from '../attendance/attendance-requests';
import { AttendanceKpis } from '../attendance/attendance-kpis';
import { ATTENDANCE_DESIGN_FIXTURE as FX } from '../attendance/attendance-design-fixture';

const noop = () => undefined;
const daily = (over = {}) => render(<AttendanceDaily data={{ ...FX.daily, ...over }} onPrev={noop} onNext={noop} onDownload={noop} downloading={false} filtered={false} />);

describe('Attendance daily register', () => {
  it('shows the Excel download to HR and admins only, and never a PDF button', () => {
    daily();
    expect(screen.getByRole('button', { name: /download excel/i })).toBeInTheDocument();
    expect(screen.queryByText(/pdf/i)).not.toBeInTheDocument();
    daily({ canExport: false, scope: 'TEAM' });
    expect(screen.getAllByRole('button', { name: /download excel/i })).toHaveLength(1);
  });

  it('has no work-from-home tile and no "Where" column', () => {
    daily();
    expect(screen.queryByText(/work from home/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Where' })).not.toBeInTheDocument();
  });

  it('says "No processed days yet" instead of zeros when there are no records', () => {
    daily({ processed: false });
    expect(screen.getByText('No processed days yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});

describe('Attendance monthly register', () => {
  it('has no "of which WFH" column, and payable days show "—", not a number', () => {
    render(<AttendanceMonthly data={FX.monthly} onPrev={noop} onNext={noop} canPrev onDownload={noop} downloading={false} filtered={false} target={90} />);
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

  it('shows no Approve/Reject on your own request, and no Transfer or test-entry anywhere', () => {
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
    await waitFor(() => expect(decide).toHaveBeenCalledWith(expect.objectContaining({ id: cor.id }), 'no', 'No punch on the device.'));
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

  it('an approval the server cannot apply (day not processed, no attendance setup) gets a plain message, not "Internal server error"', async () => {
    const dialog = await approveCorrection(Object.assign(new Error('Internal server error'), { status: 500 }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent(NOT_APPLIED_TEXT));
    expect(within(dialog).queryByText(/internal server error/i)).not.toBeInTheDocument();
  });

  it("the server's refusal for a day that cannot be made official is shown as it says it", async () => {
    const refusal = Object.assign(new Error('Attendance does not apply to this employee on 2026-11-04, so there is no attendance day to correct.'), {
      status: 409,
      code: 'ATTENDANCE_NOT_OFFICIAL',
    });
    const dialog = await approveCorrection(refusal);
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Attendance does not apply to this employee on 2026-11-04'));
  });
});

describe('Attendance KPI cards', () => {
  it('say "No processed days yet" instead of zeros when there are no daily records', () => {
    render(<AttendanceKpis data={{ ...FX.analytics, processed: false }} />);
    expect(screen.getAllByText('No processed days yet').length).toBeGreaterThan(0);
    expect(screen.queryByText('0.0%')).not.toBeInTheDocument();
  });
});
