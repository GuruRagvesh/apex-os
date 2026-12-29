// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { ImportChoice } from '../attendance/import-choice';
import { HolidayImportDialog } from '../attendance/holiday-import-dialog';
import type { HolidayLine, HolidayReading } from '../attendance/holiday-import-api';

const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const line = (row: number, over: Partial<HolidayLine>): HolidayLine => ({ id: `0:${row}`, sheet: 'HOLIDAYS', row, date: '2027-02-10', day: '', occasion: 'Test Day', status: 'Holiday', state: 'NEW', before: null, problem: null, canConfirmDate: false, past: false, ...over });
const reading = (lines: HolidayLine[], counts: Partial<HolidayReading['counts']>): HolidayReading => ({ fileName: 'h.xlsx', years: ['2027'], calendar: 'c', calendars: [{ key: 'c', name: 'Company', people: 9 }], lines, onlyInApex: [], counts: { add: 0, change: 0, choose: 0, kept: 0, same: 0, problems: 0, past: 0, ...counts }, issueCount: 0, issues: [] });
const setupSent = (call: number) => JSON.parse((post.mock.calls[call][1] as FormData).get('setup') as string);
const open = () => {
  const onDone = jest.fn();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><HolidayImportDialog onClose={jest.fn()} onDone={onDone} /></QueryClientProvider>);
  return onDone;
};
const pick = () => fireEvent.change(screen.getByLabelText('Holiday file'), { target: { files: [new File(['x'], 'h.xlsx')] } });

beforeEach(() => {
  jest.clearAllMocks();
  get.mockImplementation((url: string) => Promise.resolve(url.endsWith('/imports') ? { imports: [] } : { xlsx: 'p', csv: 'p', json: 'p' }));
});

it('Import sheet offers holidays after attendance and leave balances', () => {
  const onPick = jest.fn();
  render(<ImportChoice onPick={onPick} onClose={jest.fn()} />);
  const names = ['Import attendance sheet', 'Import leave balance sheet', 'Import holidays'];
  names.forEach((n, i) => expect(screen.getAllByRole('button')[i + 1]).toHaveTextContent(n));
  fireEvent.click(screen.getByRole('button', { name: /Import holidays/ }));
  expect(onPick).toHaveBeenCalledWith('holidays');
});

it('shows the new holidays, then saves them', async () => {
  const onDone = open();
  for (const f of ['Excel', 'CSV', 'JSON']) expect(screen.getByRole('button', { name: `Download ${f} template` })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
  post.mockResolvedValueOnce(reading([line(2, {}), line(3, { state: 'PROBLEM', problem: 'The occasion is missing.', occasion: '' })], { add: 1, problems: 1 }));
  pick();
  expect(await screen.findAllByText('Wed, 10 Feb 2027')).toHaveLength(2);
  expect(screen.getByText('The occasion is missing.')).toBeInTheDocument();
  post.mockResolvedValueOnce({ importId: 'i', saved: 1, counts: {}, lines: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Import 1 holiday' }));
  await waitFor(() => expect(onDone).toHaveBeenCalledWith('1 holiday saved'));
  expect(post.mock.calls.map((c) => c[0])).toEqual(['/attendance/calendar/holidays/import/read', '/attendance/calendar/holidays/import']);
    // Without this the shared client turns the form into JSON and the server says "No file was uploaded."
    for (const call of post.mock.calls) expect(call[2]).toMatchObject({ headers: { 'Content-Type': 'multipart/form-data' } });
});

it('a holiday that differs in Apex has to be chosen first', async () => {
  open();
  const moved = line(2, { state: 'DIFFERENT', before: { id: 'h', date: '2027-02-11', name: 'Test Day', optional: false } });
  post.mockResolvedValueOnce(reading([moved], { choose: 1 }));
  pick();
  fireEvent.click(await screen.findByRole('button', { name: 'Choose for 1 holiday' }));
  fireEvent.click(screen.getByRole('radio', { name: /^Sheet data/ }));
  post.mockResolvedValueOnce(reading([{ ...moved, state: 'CHANGE' }], { change: 1 }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply this' }));
  expect(await screen.findByRole('button', { name: 'Import 1 holiday' })).toBeEnabled();
  expect(setupSent(1).sides).toEqual({ '0:2': 'SHEET' });
});

it('a weekday that does not match is confirmed with one button', async () => {
  open();
  post.mockResolvedValueOnce(reading([line(2, { state: 'PROBLEM', canConfirmDate: true, problem: '10 Feb 2027 is a Wednesday, but the sheet says Monday.' })], { problems: 1 }));
  pick();
  post.mockResolvedValueOnce(reading([line(2, {})], { add: 1 }));
  fireEvent.click(await screen.findByRole('button', { name: 'The date is right: Test Day' }));
  expect(await screen.findByRole('button', { name: 'Import 1 holiday' })).toBeEnabled();
  expect(setupSent(1).dateIsRight).toEqual(['0:2']);
});
