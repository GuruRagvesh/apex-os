// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { AssetFormDialog } from '../assets/assets-dialogs';
import { chooseOption } from '../../../__tests__/helpers/select-helpers';
import type { AssetsRegisterData, RegisterAssetRow } from '../assets/assets-types';

// jsdom has no ResizeObserver.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

// Synthetic data only: invented types and brands.
const TYPES: AssetsRegisterData['types'] = [{ id: 't-lap', label: 'LAPTOP', codePrefix: 'L', hasSpecs: true }, { id: 't-mon', label: 'MONITOR', codePrefix: 'M', hasSpecs: false }];
const noop = () => undefined;
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

/** The field names in the order they sit in the form grid (the visible label, without the "*"). */
const labels = () => {
  const grid = document.querySelector('[role="dialog"] .fg')!;
  expect(grid).not.toBeNull();
  return [...grid.querySelectorAll('.fl')].map((el) => (el.firstChild?.textContent ?? '').replace(/\s*\*$/, '').trim());
};

beforeEach(() => {
  jest.clearAllMocks();
  (api.get as jest.Mock).mockResolvedValue({ prefix: 'M', assetCode: 'M-07' });
});

describe('Add asset: the design’s two-column rows, every field kept', () => {
  it('one item: fields pair up in rows as the design draws them, then the fields the design lacks', () => {
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
    chooseOption('Type', 'MONITOR (M-)');
    expect(labels()).toEqual([
      'Type', 'How many',
      'Brand', 'Model',
      'Owned or rented', 'Vendor',
      'Price (₹)', 'Serial no.',
      'Asset ID', 'Entity',
      'Date bought', 'Warranty ends',
      'Condition', 'Charger included',
      'Specification', 'Notes',
    ]);
  });

  it('a type with specs: the spec fields sit in one row under brand and model', () => {
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
    chooseOption('Type', 'LAPTOP (L-)');
    const l = labels();
    expect(l.slice(0, 8)).toEqual(['Type', 'How many', 'Brand', 'Model', 'Processor', 'RAM (GB)', 'Storage (GB)', 'Other']);
    expect(screen.getByRole('group', { name: 'Specs' }).className).toMatch(/\bspecs\b/);
    expect(l).not.toContain('Specification');
  });

  it('more than one and rented: serial numbers and rent take their places; no Asset ID', () => {
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
    chooseOption('Type', 'MONITOR (M-)');
    fireEvent.change(screen.getByLabelText(/^How many/), { target: { value: '3' } });
    chooseOption('Owned or rented', 'Rented');
    expect(labels()).toEqual([
      'Type', 'How many', 'Brand', 'Model', 'Owned or rented', 'Vendor', 'Rent (₹ a month)', 'Serial numbers, one per line',
      'Entity', 'Date rented', 'Warranty ends', 'Condition', 'Charger included', 'Specification', 'Notes',
    ]);
  });

  it('edit keeps its fields (no How many, no Asset ID)', () => {
    const row = { id: 'a-1', code: 'TST-1', typeId: 't-mon', type: 'MONITOR', hasSpecs: false, brandModel: 'Acme View', brand: 'Acme', model: 'View', specs: null } as unknown as RegisterAssetRow;
    withQuery(<AssetFormDialog row={row} types={TYPES} onClose={noop} onDone={noop} />);
    expect(labels()).toEqual(['Type', 'Brand', 'Model', 'Owned or rented', 'Vendor', 'Price (₹)', 'Serial no.', 'Entity', 'Date bought', 'Warranty ends', 'Condition', 'Charger included', 'Specification', 'Notes']);
  });

  it('opens with no type unless the dev fixture presets one; Edit ignores the preset', () => {
    const { unmount } = withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
    expect(screen.queryByRole('group', { name: 'Specs' })).not.toBeInTheDocument();
    expect(labels()).toContain('Specification');
    unmount();
    const r2 = withQuery(<AssetFormDialog types={TYPES} initialTypeId="t-lap" onClose={noop} onDone={noop} />);
    expect(screen.getByRole('group', { name: 'Specs' })).toBeInTheDocument();
    r2.unmount();
    const row = { id: 'a-1', code: 'TST-1', typeId: 't-mon', type: 'MONITOR', hasSpecs: false, brandModel: 'Acme View', brand: 'Acme', model: 'View', specs: null } as unknown as RegisterAssetRow;
    withQuery(<AssetFormDialog row={row} types={TYPES} initialTypeId="t-lap" onClose={noop} onDone={noop} />);
    expect(screen.queryByRole('group', { name: 'Specs' })).not.toBeInTheDocument();
  });

  it('hints that repeat the label or placeholder move to the tooltip; the How many rule stays visible', () => {
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
    chooseOption('Type', 'MONITOR (M-)');
    expect(screen.getByText('Each gets its own asset ID')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Asset ID/).getAttribute('title')).toMatch(/^Leave empty to/);
    expect(screen.getByLabelText(/^Specification/).getAttribute('title')).toBe('Size, colour, plan or anything that tells items apart.');
  });
});
