// HR Management -> Assets "Next 30 days": the chart plots the server's daily
// series, the legend counts each list, and Joiner forms / Return form open the
// send-asset-form dialog with the people already ticked. The register's Form /
// Return open the same dialog for that person. Synthetic data only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { api } from '@apex/shared-auth';
import { AssetsAnalytics, next30People } from '../assets/assets-analytics';
import { AssetsRegister, NOT_MATCHED, personForm } from '../assets/assets-register';
import { ASSETS_DESIGN_FIXTURE } from '../assets/assets-design-fixture';
import type { AssetsRegisterData, AssetsTabData } from '../assets/assets-types';

const post = api.post as jest.Mock;
const noop = () => {};
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

const day = (i: number) => new Date(Date.UTC(2026, 11, 5 + i)).toISOString().slice(0, 10);
function data(empty = false): AssetsTabData {
  const d = JSON.parse(JSON.stringify(ASSETS_DESIGN_FIXTURE.analytics)) as AssetsTabData;
  d.range.today = '2026-12-05';
  const days = Array.from({ length: 31 }, (_, i) => ({ day: day(i), returns: 0, joiners: 0, warranties: 0, renewals: 0, repairs: 0 }));
  if (!empty) {
    days[5].returns = 1; // 12-10
    days[7].joiners = 1; // 12-12
    days[15].returns = 2; // 12-20
    days[0].warranties = 1;
    days[30].renewals = 1;
    days[13].repairs = 1;
  }
  d.next30 = empty
    ? { joiners: [], leavers: [], returns: [], warranties: [], renewals: [], backFromRepair: [], days }
    : {
      joiners: [{ id: 'p4', name: 'Dev Test', department: null, joinsOn: '2026-12-12', items: 0 }, { id: 'p5', name: 'Ela Test', department: null, joinsOn: '2026-12-15', items: 1 }],
      leavers: [],
      returns: [
        { assetId: 'a1', code: 'L-1', type: 'Laptop', person: { id: 'p1', name: 'Asha Test', department: null }, dueOn: '2026-12-10', why: 'RETURN_DATE' },
        { assetId: 'm1', code: 'M-1', type: 'Monitor', person: { id: 'p2', name: 'Bilal Test', department: null }, dueOn: '2026-12-20', why: 'LEAVING' },
        { assetId: 'm2', code: 'M-2', type: 'Monitor', person: { id: 'p2', name: 'Bilal Test', department: null }, dueOn: '2026-12-20', why: 'LEAVING' },
      ],
      warranties: [{ assetId: 'a4', code: 'L-4', type: 'Laptop', endsOn: '2026-12-05' }],
      renewals: [{ assetId: 'r1', code: 'R-1', type: 'Laptop', renewsOn: '2027-01-04' }],
      backFromRepair: [{ assetId: 'a5', code: 'L-5', type: 'Laptop', expectedOn: '2026-12-18' }],
      days,
    };
  return d;
}

beforeAll(() => {
  (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
beforeEach(() => post.mockReset().mockResolvedValue({ formCode: 'AF-1', recipientName: 'Dev Test', emailSentAt: 'x' }));

const legend = (name: string) => screen.getAllByText(name).find((el) => el.tagName === 'SPAN')!.querySelector('b')!.textContent;

describe('Next 30 days', () => {
  it('the people helper: joiners holding nothing, distinct matched holders with returns', () => {
    expect(next30People(data())).toEqual({ joiners: [{ id: 'p4', name: 'Dev Test' }], returners: [{ id: 'p1', name: 'Asha Test' }, { id: 'p2', name: 'Bilal Test' }], unmatched: 0 });
  });
  it('legend counts each list; the chart has a column for each day with something due', () => {
    const { container } = wrap(<AssetsAnalytics data={data()} onType={noop} onAttention={noop} onDepartment={noop} />);
    expect(legend('Returns due')).toBe('3');
    expect(legend('Joiners need kit')).toBe('1');
    expect(legend('Warranties ending')).toBe('1');
    expect(legend('Rent renewals')).toBe('1');
    expect(legend('Back from repair')).toBe('1');
    const cols = [...container.querySelectorAll('g[data-day]')].map((g) => [g.getAttribute('data-day'), g.querySelectorAll('rect').length]);
    expect(cols).toEqual([['2026-12-05', 1], ['2026-12-10', 1], ['2026-12-12', 1], ['2026-12-18', 1], ['2026-12-20', 1], ['2027-01-04', 1]]);
  });
  it('nothing due: an empty note, and the buttons say why they are off', () => {
    wrap(<AssetsAnalytics data={data(true)} onType={noop} onAttention={noop} onDepartment={noop} />);
    expect(screen.getByText('Nothing falls due in the next 30 days')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Joiner forms (No joiner without kit starts in the next 30 days)' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Return form (No returns due in the next 30 days)' })).toBeDisabled();
  });
  it('Joiner forms opens the dialog with the joiners who need kit ticked, as an assign form, and sends it', async () => {
    const onSent = jest.fn();
    wrap(<AssetsAnalytics data={data()} onType={noop} onAttention={noop} onDepartment={noop} onSent={onSent} />);
    fireEvent.click(screen.getByRole('button', { name: 'Joiner forms' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: 'Dev Test' })).toBeChecked();
    expect(within(dialog).queryByText('Ela Test')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: /Assign assets/ })).toBeChecked();
    expect(within(dialog).queryByRole('radio', { name: /Handover/ })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send form' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'ASSIGN', scope: 'MULTIPLE', recipientId: 'p4' }));
    await waitFor(() => expect(onSent).toHaveBeenCalledWith('Form AF-1 sent to Dev Test'));
  });
  it('Return form opens the dialog with each person who has items due back, as a handover batch', async () => {
    post.mockResolvedValue({ batchId: 'B-1', forms: [{ formCode: 'AF-2', recipientName: 'Asha Test', emailSentAt: 'x' }] });
    wrap(<AssetsAnalytics data={data()} onType={noop} onAttention={noop} onDepartment={noop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Return form' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: 'Asha Test' })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: 'Bilal Test' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: /Handover/ })).toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send 2 forms' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'HANDOVER', scope: 'MULTIPLE', recipientIds: ['p1', 'p2'] }));
  });
});

describe('register By person: Form and Return', () => {
  it('Form = assign form for a current holder; Return = handover for a leaver; unmatched says why', () => {
    expect(personForm({ person: { id: 'p1', name: 'Asha Test' }, left: false })).toMatchObject({ label: 'Form', preset: { recipientId: 'p1', purposes: ['ASSIGN'] } });
    expect(personForm({ person: { id: 'p2', name: 'Bilal Test' }, left: true })).toMatchObject({ label: 'Return', preset: { recipientId: 'p2', purposes: ['HANDOVER'] } });
    expect(personForm({ person: { id: null, name: 'Someone' }, left: false })).toEqual({ label: 'Form', why: NOT_MATCHED });
  });
  it('the row button opens the dialog for that person', () => {
    const reg: AssetsRegisterData = {
      view: 'person', assets: [], attentionCount: 0, total: 1, can: { register: true, stockActions: true, adminActions: false }, types: [{ id: 't', label: 'Laptop', codePrefix: 'L', hasSpecs: false }],
      people: [
        { person: { id: 'p2', name: 'Bilal Test', department: null }, left: true, items: [{ assetId: 'm1', code: 'M-1', type: 'Laptop', brandModel: 'X', since: null, allocationId: 'x2', unclear: false }] },
        { person: { id: null, name: 'Ravi Test', department: null }, left: false, items: [{ assetId: 'm9', code: 'M-9', type: 'Laptop', brandModel: 'X', since: null, allocationId: 'x9', unclear: false }] },
      ],
    };
    wrap(<AssetsRegister data={reg} view="person" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    expect(screen.getByRole('button', { name: `Form (${NOT_MATCHED})` })).toBeDisabled();
    expect(screen.queryByText(/schema change/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Return form for Bilal Test' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Bilal Test')).toBeInTheDocument();
    expect(within(dialog).getByRole('radio', { name: /Handover/ })).toBeChecked();
  });
});
