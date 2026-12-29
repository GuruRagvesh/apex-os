// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { ExportDialog, presetRange } from '../attendance/export-dialog';

const get = api.get as jest.Mock;
// Synthetic people only.
const PEOPLE = {
  scope: 'COMPANY',
  people: [
    { id: 'u1', name: 'Test One', employeeId: 'E1', departmentId: 'd1', type: 'FULL_TIME', left: false },
    { id: 'u2', name: 'Test Two', employeeId: 'E2', departmentId: 'd2', type: 'INTERN', left: false },
  ],
};
const saved: string[] = [];
const open = (over: Partial<React.ComponentProps<typeof ExportDialog>> = {}) => {
  const done = jest.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ExportDialog today="2026-12-29" month="2026-12" company departments={[{ id: 'd1', label: 'Ops' }, { id: 'd2', label: 'Sales' }]} types={[{ key: 'INTERN', label: 'Intern' }]} onClose={() => undefined} onDone={done} {...over} />
    </QueryClientProvider>,
  );
  return done;
};
const files = () => get.mock.calls.filter((c) => c[0] === '/hr-analytics/export').map((c) => c[1].params);

beforeEach(() => {
  get.mockReset();
  saved.length = 0;
  get.mockImplementation((url: string) => Promise.resolve(url.endsWith('/people') ? PEOPLE : new Blob(['x'])));
  Object.assign(URL, { createObjectURL: jest.fn(() => 'blob:x'), revokeObjectURL: jest.fn() });
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
});

describe('Export sheet', () => {
  it('no filter chosen: this month, everyone, attendance in Excel', async () => {
    const done = open();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith('File downloaded'));
    expect(files()).toEqual([{ dateRanges: '2026-12-01..2026-12-29', data: 'attendance', format: 'xlsx' }]);
    expect(saved).toEqual(['attendance-2026-12-01-to-2026-12-29.xlsx']);
  });

  it('starts from the month on the screen', async () => {
    open({ month: '2026-06' });
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(files()).toHaveLength(1));
    expect(files()[0].dateRanges).toBe('2026-06-01..2026-06-30');
  });

  it('both kinds of data in two file types: four files, one after the other', async () => {
    const done = open();
    fireEvent.click(screen.getByRole('checkbox', { name: /Leave balance data/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'CSV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download 4 files' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith('4 files downloaded'), { timeout: 4000 });
    expect(files().map((p) => `${p.data}.${p.format}`)).toEqual(['attendance.xlsx', 'attendance.csv', 'leave.xlsx', 'leave.csv']);
    // A balance is the figure of the day it is downloaded.
    expect(saved).toEqual(['attendance-2026-12-01-to-2026-12-29.xlsx', 'attendance-2026-12-01-to-2026-12-29.csv', 'leave-balances-2026-12-29.xlsx', 'leave-balances-2026-12-29.csv']);
  });

  it('zip: one request with everything', async () => {
    const done = open();
    fireEvent.click(screen.getByRole('checkbox', { name: /Leave balance data/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'JSON' }));
    fireEvent.click(screen.getByRole('button', { name: 'One zip file' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download zip' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith('Zip downloaded'));
    expect(files()).toEqual([{ dateRanges: '2026-12-01..2026-12-29', data: 'attendance,leave', format: 'xlsx,json', zip: 'true' }]);
    expect(saved).toEqual(['apex-export-2026-12-01-to-2026-12-29.zip']);
  });

  it('department and person narrow the files; a department hides people outside it', async () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Department' }));
    fireEvent.click(screen.getByRole('option', { name: 'Ops' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Person/ })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: /Person/ }));
    expect(screen.queryByRole('option', { name: /Test Two/ })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: /Test One/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(files()).toHaveLength(1));
    expect(files()[0]).toMatchObject({ departmentId: 'd1', people: 'u1' });
  });

  it('nothing ticked: no download; the server\'s reason is shown when it refuses', async () => {
    open();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Excel' }));
    expect(screen.getByText('Choose a file type')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Excel' }));
    get.mockImplementation(() => Promise.reject({ response: { data: { message: 'There is no attendance for these filters.' } } }));
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(await screen.findByText('There is no attendance for these filters.')).toBeInTheDocument();
  });

  it('team leads and managers are not offered leave balances', () => {
    open({ company: false });
    expect(screen.queryByRole('checkbox', { name: /Leave balance data/ })).toBeNull();
    expect(screen.getByText(/Your whole team ·/)).toBeInTheDocument();
  });

  it('quick choices as dates, also over a new year', () => {
    expect(presetRange('last7', '2026-12-29')).toEqual({ from: '2026-12-23', to: '2026-12-29' });
    expect(presetRange('lastMonth', '2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetRange('month', '2027-01-05')).toEqual({ from: '2027-01-01', to: '2027-01-05' });
  });
});
