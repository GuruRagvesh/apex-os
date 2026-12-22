// Two React copies in the repo: point the code under test at the root one (same as assets-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
// The New asset forms page opens through the router (it is a page now, not a pop-up).
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => mockRouter }));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));

import { render, screen, within } from '@testing-library/react';
import { AssetsRegister } from '../assets/assets-register';
import { AssetsRequests } from '../assets/assets-requests';
import type { AssetsCan, AssetsRegisterData, AssetsRequestsData } from '../assets/assets-types';
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const withQuery = (ui: ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const HR: AssetsCan = { register: true, stockActions: true, adminActions: false };
const noop = () => undefined;
const item = (code: string) => ({ assetId: code, code, type: 'LAPTOP', brandModel: 'Model X', since: '2026-11-01', allocationId: `al-${code}`, unclear: false });

describe('Assets: job title and department (owner run 3, decision 1)', () => {
  it('register by person: job title · department, "—" where not recorded', () => {
    const data: AssetsRegisterData = {
      view: 'person', assets: [], attentionCount: 0, total: 2, can: HR, types: [],
      people: [
        { person: { id: 'u-1', name: 'Asha Test', department: 'Ops', designation: 'Trainer' }, left: false, items: [item('L001')] },
        { person: { id: 'u-2', name: 'Ravi Test', department: null, designation: null }, left: false, items: [item('L002')] },
      ],
    };
    withQuery(<AssetsRegister data={data} view="person" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    expect(screen.getByText('Trainer · Ops')).toBeTruthy();
    expect(screen.getByText('— · —')).toBeTruthy();
  });

  it('forms show the recipient department; movements show the holder department; "—" when missing', () => {
    const data: AssetsRequestsData = {
      requests: [], can: HR, alertDays: 3,
      forms: [
        { id: 'f-1', code: 'AF-1', purpose: 'ASSIGN', status: 'PRINTED', recipient: 'Asha Test', department: 'Ops', sentOn: '2026-12-01', items: 1 },
        { id: 'f-2', code: 'AF-2', purpose: 'ASSIGN', status: 'PRINTED', recipient: 'Ravi Test', department: null, sentOn: '2026-11-30', items: 1 },
      ],
      movements: [
        { allocationId: 'al-1', assetId: 'a-1', code: 'L001', type: 'LAPTOP', person: 'Asha Test', department: 'Ops', kind: 'GIVEN', on: '2026-12-01' },
        { allocationId: 'al-2', assetId: 'a-2', code: 'L002', type: 'LAPTOP', person: 'Ravi Test', kind: 'RETURNED', on: '2026-11-20' },
      ],
    };
    render(<AssetsRequests data={data} onDone={noop} />);
    const forms = within(screen.getByRole('link', { name: 'AF-1' }).closest('table') as HTMLElement);
    expect(forms.getByText('Asha Test').closest('td')?.textContent).toBe('Asha TestOps');
    expect(forms.getByText('Ravi Test').closest('td')?.textContent).toBe('Ravi Test—');
    const moves = within(screen.getByRole('region', { name: 'Recent movements' }));
    const cells = (code: string) => Array.from(moves.getByText(code).closest('tr')!.querySelectorAll('td')).map((td) => td.textContent);
    expect(cells('L001').at(-1)).toBe('Ops');
    expect(cells('L002').at(-1)).toBe('—');
  });
});
