// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { AttendanceImportDialog } from '../attendance/attendance-import-dialog';

const post = api.post as jest.Mock;
const get = api.get as jest.Mock;
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
/** GET answers by address: the prompts the pop-up loads on open, and the rows of a checked batch. */
const rowsAre = (rows: unknown) => get.mockImplementation((url: string) => Promise.resolve(url.endsWith('sheet-prompts') ? {} : rows));
const pick = () => fireEvent.change(screen.getByLabelText('Attendance file'), { target: { files: [new File(['x'], 'nov.xlsx')] } });

// Synthetic people and codes only.
const READING = {
  fileName: 'nov.xlsx',
  sheets: [{ name: 'Nov', rows: 4 }, { name: 'Notes', rows: 2 }],
  sheet: 'Nov',
  remembered: false,
  headerRow: 0,
  layout: 'GRID',
  month: '2026-11',
  dateOrder: 'DMY',
  columns: [
    { index: 0, header: 'Emp Code', samples: ['E1'], field: 'employeeId' },
    { index: 1, header: 'Name', samples: ['Test One'], field: 'employeeName' },
    { index: 2, header: 'Department', samples: ['Sales'], field: 'extra' },
    ...Array.from({ length: 7 }, (_, i) => ({ index: 3 + i, header: String(i + 1), samples: [], field: 'extra', day: i + 1 })),
  ],
  codes: [{ code: 'P', count: 5, meaning: 'PRESENT' }, { code: 'TRNG', count: 1, meaning: 'KEEP' }],
  people: [
    { key: 'id:E1', sheetId: 'E1', sheetName: 'Test One', rows: 1, userId: 'u1', how: 'id', candidates: [] },
    { key: 'name:test two', sheetId: '', sheetName: 'Test Two', rows: 1, userId: null, how: 'none', candidates: [] },
  ],
  directory: [{ id: 'u1', name: 'Test One', employeeId: 'E1' }, { id: 'u2', name: 'Test Two Person', employeeId: 'E2' }],
};
const row = (over: Record<string, unknown>) => ({
  id: String(Math.random()), rowNumber: 200, rawEmployeeId: 'E1', rawName: 'Test One', rawDate: '2026-11-01', userId: 'u1',
  businessDate: '2026-11-01T00:00:00.000Z', proposedStatus: 'PRESENT', proposedPunchIn: null, proposedPunchOut: null,
  currentStatus: null, classification: 'NEW', messages: [], warnings: [], applyState: 'PENDING',
  sourceCells: { sheetRow: 2, column: '1', cells: { 'Emp Code': 'E1', Department: 'Sales', '1': 'P' } },
  ...over,
});

beforeEach(() => jest.clearAllMocks());

describe('HR Attendance: Import sheet', () => {
  it('reads the sheet on pick and shows columns, codes, people to check and other sheets', async () => {
    post.mockResolvedValueOnce(READING);
    withQuery(<AttendanceImportDialog onClose={() => undefined} onDone={() => undefined} />);
    pick();
    await screen.findByText('People to check (1)');
    expect(post).toHaveBeenCalledWith('/attendance/import/read', expect.any(FormData), expect.anything());
    expect(screen.getByText('Emp Code')).toBeInTheDocument();
    expect(screen.getByText('TRNG')).toBeInTheDocument();
    expect(screen.getByText('Other sheets in this file (not read) (1)')).toBeInTheDocument();
    expect(screen.getByText(/No match/)).toBeInTheDocument();
    // A scroll box inside the section would cut off the open list of people.
    const picker = screen.getByRole('button', { name: 'Who is Test Two' });
    for (let el = picker.parentElement; el && el.tagName !== 'DETAILS'; el = el.parentElement) expect(el.style.overflowY).toBe('');
    fireEvent.click(picker);
    expect(screen.getByRole('option', { name: /Test Two Person/ })).toBeInTheDocument();
  });

  it('previews every row, including kept rows and problems, then imports the changing days', async () => {
    post
      .mockResolvedValueOnce(READING)
      .mockResolvedValueOnce({ id: 'b1', reference: 'AI-1', status: 'READY_FOR_REVIEW' })
      .mockResolvedValueOnce({ status: 'APPROVED' })
      .mockResolvedValueOnce({ reference: 'AI-1', status: 'APPLIED', attempted: 1, applied: 1, stale: 0, failed: 0, noOps: 0 });
    rowsAre([
      row({}),
      row({ classification: 'KEPT', messages: ['KEPT_CODE_NOT_IN_APEX'], proposedStatus: null, rawStatus: 'TRNG' }),
      row({ classification: 'INVALID', messages: ['EMPLOYEE_UNKNOWN'], rawName: 'Test Two', userId: null }),
    ]);
    const onDone = jest.fn();
    withQuery(<AttendanceImportDialog onClose={() => undefined} onDone={onDone} />);
    pick();
    await screen.findByText('People to check (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Check rows' }));
    await screen.findByText('Kept, not applied (1)');
    expect(screen.getByText('Problems (not applied) (1)')).toBeInTheDocument();
    expect(screen.getByText(/Code with no Apex status/)).toBeInTheDocument();
    expect(screen.getByText('Not matched to anyone in Apex')).toBeInTheDocument();
    expect(screen.getByText(/Extra columns kept on every row: Department/)).toBeInTheDocument();
    // The sheet's own cells travel with the row.
    expect(screen.getAllByText(/Department: Sales/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Import 1 day' }));
    await screen.findByRole('button', { name: 'Import 1 day' });
    await new Promise((r) => setTimeout(r, 0));
    expect(post).toHaveBeenCalledWith('/attendance/import/b1/approve');
    expect(post).toHaveBeenCalledWith('/attendance/import/b1/apply');
    expect(onDone).toHaveBeenCalledWith('Imported 1 day');
  });

  it('shows days where the system and the sheet differ, and applies the side HR clicks', async () => {
    const two = (id: string, over: Record<string, unknown>) => row({ id, classification: 'CHANGE', currentStatus: 'HALF_DAY', currentPunchIn: '2026-11-01T05:10:00.000Z', currentPunchOut: '2026-11-01T09:04:00.000Z', twoAnswers: 'STATUS', proposedStatus: 'ABSENT', ...over });
    const before = [two('r1', {}), two('r2', { rawName: 'Test Two', twoAnswers: 'TIMES', proposedStatus: 'PRESENT', proposedPunchIn: '2026-11-01T04:00:00.000Z' }), row({ id: 'r3' })];
    let rows: unknown = before;
    get.mockImplementation((url: string) => Promise.resolve(url.endsWith('sheet-prompts') ? {} : rows));
    post
      .mockResolvedValueOnce(READING)
      .mockResolvedValueOnce({ id: 'b7', reference: 'AI-7', status: 'READY_FOR_REVIEW' })
      .mockResolvedValueOnce({ system: 1, sheet: 1 });
    withQuery(<AttendanceImportDialog onClose={() => undefined} onDone={() => undefined} />);
    pick();
    await screen.findByText('People to check (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Check rows' }));
    await screen.findByText('2 days have different data in the system and the sheet');
    const apply = screen.getByRole('button', { name: 'Apply this' });
    expect(apply).toBeDisabled();
    // One side for the whole list, then one day changed by hand.
    fireEvent.click(screen.getAllByRole('button', { name: 'Select all 2' })[1]);
    fireEvent.click(screen.getByRole('radio', { name: /^System data, Test One/ }));
    expect(screen.getByRole('radio', { name: /^Sheet data, Test One.*Absent/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('Every day is chosen')).toBeInTheDocument();
    rows = [{ ...before[0], classification: 'KEPT', twoAnswers: null, messages: ['KEPT_SYSTEM_DATA'], sourceCells: { sheetRow: 2, cells: {}, twoAnswers: { choice: 'SYSTEM', byName: 'Test HR' } } }, before[1], before[2]];
    fireEvent.click(apply);
    await screen.findByText('Test HR chose the system data');
    expect(post).toHaveBeenLastCalledWith('/attendance/import/b7/choices', { choices: { r1: 'SYSTEM', r2: 'SHEET' } }, expect.anything());
    expect(screen.queryByText(/different data in the system/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Import 2 days' })).toBeEnabled();
  });

  it('shows punches of a day with no result yet, with the side HR chose last time already selected', async () => {
    const day = (id: string, over: Record<string, unknown>) => row({ id, classification: 'NEW', currentStatus: null, currentPunchIn: '2026-11-01T05:10:00.000Z', currentPunchOut: '2026-11-02T00:10:00.000Z', twoAnswers: 'STATUS', proposedStatus: 'ABSENT', ...over });
    rowsAre([day('r1', { chosenBefore: 'SYSTEM' }), day('r2', { rawName: 'Test Two', currentPunchOut: null, twoAnswers: 'TIMES', proposedStatus: 'PRESENT', proposedPunchIn: '2026-11-01T04:00:00.000Z', proposedPunchOut: '2026-11-01T13:00:00.000Z' })]);
    post.mockResolvedValueOnce(READING).mockResolvedValueOnce({ id: 'b7', reference: 'AI-7', status: 'READY_FOR_REVIEW' });
    withQuery(<AttendanceImportDialog onClose={() => undefined} onDone={() => undefined} />);
    pick();
    await screen.findByText('People to check (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Check rows' }));
    expect(await screen.findByRole('radio', { name: /^System data, Test One.*Punched, .*next day/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /^System data, Test Two.*Punched, .*no punch out/ })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/Days you chose before are already selected/)).toBeInTheDocument();
    expect(screen.getByText('1 of 2 still to choose')).toBeInTheDocument();
    // Taking the system side of a day it has no punch out for says what that means.
    expect(screen.queryByText(/no punch out there/)).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /^System data, Test Two/ }));
    expect(screen.getByText('1 day you gave the system data has no punch out there.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /^Sheet data, Test Two/ }));
    expect(screen.queryByText(/no punch out there/)).toBeNull();
  });

  it('says which days were missed, stays open, and saves only those', async () => {
    let made = [{ id: 'b9', fileName: 'nov.xlsx', status: 'PARTIALLY_APPLIED', appliedRows: 1, failedRows: 1, periodFrom: null, periodTo: null }];
    post
      .mockResolvedValueOnce(READING)
      .mockResolvedValueOnce({ id: 'b9', reference: 'AI-9', status: 'READY_FOR_REVIEW' })
      .mockResolvedValueOnce({ status: 'APPROVED' })
      .mockResolvedValueOnce({ reference: 'AI-9', status: 'PARTIALLY_APPLIED', attempted: 2, applied: 1, stale: 0, failed: 1, noOps: 0 })
      .mockResolvedValueOnce({ status: 'READY_FOR_REVIEW' })
      .mockResolvedValueOnce({ status: 'APPROVED' })
      .mockResolvedValueOnce({ reference: 'AI-9', status: 'APPLIED', attempted: 1, applied: 1, stale: 0, failed: 0, noOps: 0 });
    get.mockImplementation((url: string) => Promise.resolve(url.endsWith('sheet-prompts') ? {} : url.endsWith('/preview') ? [row({}), row({})] : made));
    const onDone = jest.fn();
    withQuery(<AttendanceImportDialog onClose={() => undefined} onDone={onDone} />);
    pick();
    await screen.findByText('People to check (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Check rows' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Import 2 days' }));
    expect(await screen.findByText(/Imported 1 day\. 1 day could not be saved/)).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByText(/1 not saved/)).toBeInTheDocument();
    made = [];
    fireEvent.click(screen.getByRole('button', { name: 'Save missed days' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('1 day saved'));
    expect(post.mock.calls.slice(4).map((c) => c[0])).toEqual(['/attendance/import/b9/re-preview', '/attendance/import/b9/approve', '/attendance/import/b9/apply']);
  });

  it('asks about days whose status and note disagree, and sends only what HR chose', async () => {
    const day = (r: number, note: string) => ({ row: r, person: 'Test One', date: `2026-11-0${r}`, sheetStatus: 'Absent', note, punches: '', why: 'NOTE' });
    post
      .mockResolvedValueOnce({ ...READING, daysToDecide: [day(2, 'Work from home'), day(3, 'Informed, sick')] })
      .mockResolvedValueOnce({ id: 'b3', reference: 'AI-3', status: 'READY_FOR_REVIEW' });
    rowsAre([row({ sourceCells: { sheetRow: 2, cells: {}, decision: { sheetStatus: 'Absent', choice: 'PRESENT', byName: 'Test HR' } } })]);
    withQuery(<AttendanceImportDialog onClose={() => undefined} onDone={() => undefined} />);
    pick();
    await screen.findByText('Days to decide (2)');
    expect(screen.getByText('Work from home')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('checkbox', { name: /^Tick Test One/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Set the ticked days to' }));
    fireEvent.click(screen.getByRole('option', { name: 'Present' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check rows' }));
    await screen.findByText('To add (1)');
    const sent = JSON.parse((post.mock.calls[1][1] as FormData).get('setup') as string);
    expect(sent.days).toEqual({ 2: 'PRESENT' });
    expect(screen.getByText('Sheet said Absent · Test HR chose Present')).toBeInTheDocument();
  });

  it("shows the server's reason when the rows cannot be checked", async () => {
    // The shared API client rejects with its own Error, not an AxiosError with a response.
    post
      .mockResolvedValueOnce(READING)
      .mockRejectedValueOnce(Object.assign(new Error('The backup storage (R2) is not set up on this server.'), { status: 503 }));
    withQuery(<AttendanceImportDialog onClose={() => undefined} onDone={() => undefined} />);
    pick();
    await screen.findByText('People to check (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Check rows' }));
    expect(await screen.findByText('The backup storage (R2) is not set up on this server.')).toBeInTheDocument();
    expect(screen.queryByText('The rows could not be checked. Try again.')).toBeNull();
  });

  it('cancels a checked batch that was not imported', async () => {
    post
      .mockResolvedValueOnce(READING)
      .mockResolvedValueOnce({ id: 'b2', reference: 'AI-2', status: 'READY_FOR_REVIEW' })
      .mockResolvedValueOnce({});
    rowsAre([row({ classification: 'MATCH' })]);
    const onClose = jest.fn();
    withQuery(<AttendanceImportDialog onClose={onClose} onDone={() => undefined} />);
    pick();
    await screen.findByText('People to check (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Check rows' }));
    await screen.findByText('Nothing in this sheet changes Apex.');
    expect((screen.getByRole('button', { name: 'Import 0 days' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(post).toHaveBeenCalledWith('/attendance/import/b2/cancel');
    expect(onClose).toHaveBeenCalled();
  });
});

describe('HR Attendance: Import sheet in Excel, CSV or JSON', () => {
  const PROMPTS = { xlsx: 'EXCEL ATT PROMPT', csv: 'CSV ATT PROMPT', json: 'JSON ATT PROMPT' };
  afterEach(() => { get.mockReset(); post.mockReset(); });

  it('three formats, each with Download template and Copy prompt; prompts never shown; JSON accepted', async () => {
    get.mockImplementation((url: string) => Promise.resolve(url.endsWith('sheet-prompts') ? PROMPTS : new Blob(['x'])));
    Object.assign(URL, { createObjectURL: jest.fn(() => 'blob:x'), revokeObjectURL: jest.fn() });
    const writeText = jest.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    withQuery(<AttendanceImportDialog onClose={() => undefined} onDone={() => undefined} />);
    for (const f of ['Excel', 'CSV', 'JSON']) {
      expect(screen.getByRole('button', { name: `Download ${f} template` })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `Copy ${f} prompt` })).toBeInTheDocument();
    }
    await waitFor(() => expect(get).toHaveBeenCalledWith('/attendance/import/sheet-prompts'));
    expect(screen.queryByText(/ATT PROMPT/)).toBeNull();
    expect((screen.getByLabelText('Attendance file') as HTMLInputElement).accept).toBe('.xlsx,.csv,.json');
    fireEvent.click(screen.getByRole('button', { name: 'Copy CSV prompt' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('CSV ATT PROMPT'));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download JSON template' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/attendance/import/sheet-template.json', { responseType: 'blob' }));
  });

  it('lists the doubts the AI wrote down; they are not imported', async () => {
    post.mockResolvedValueOnce({ ...READING, issueCount: 1, issues: [{ sheet: 'Nov', row: '40', problem: 'Total row' }] });
    withQuery(<AttendanceImportDialog onClose={() => undefined} onDone={() => undefined} />);
    pick();
    expect(await screen.findByText(/Doubts the AI listed/)).toBeInTheDocument();
    expect(screen.getByText('Nov row 40: Total row')).toBeInTheDocument();
  });
});
