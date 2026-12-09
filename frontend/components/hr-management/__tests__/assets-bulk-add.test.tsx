// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { AssetFormDialog } from '../assets/assets-dialogs';
import { chooseOption } from '../../../__tests__/helpers/select-helpers';
import type { AssetsRegisterData, RegisterAssetRow } from '../assets/assets-types';

// jsdom has no ResizeObserver.
(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

// Synthetic data only: invented types, brands, codes and serials.
const TYPES: AssetsRegisterData['types'] = [{ id: 't-lap', label: 'LAPTOP', codePrefix: 'L', hasSpecs: true }, { id: 't-mon', label: 'MONITOR', codePrefix: 'M', hasSpecs: false }];
const noop = () => undefined;
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const post = api.post as jest.Mock;
const get = api.get as jest.Mock;
const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;

beforeEach(() => {
  jest.clearAllMocks();
  get.mockResolvedValue({ prefix: 'M', assetCode: 'M-07' });
  post.mockResolvedValue({ batchId: 'b-1', count: 3, assets: [{ id: 'x1', assetCode: 'M-07' }, { id: 'x2', assetCode: 'M-08' }, { id: 'x3', assetCode: 'M-09' }] });
});

const fillBasics = () => {
  chooseOption('Type', 'MONITOR (M-)');
  fireEvent.change(field(/^Brand/), { target: { value: 'Acme' } });
  fireEvent.change(field(/^Model/), { target: { value: 'View 24' } });
};

describe('Add asset: how many', () => {
  it('shows "How many" (1–50, default 1) with its helper text; one item keeps the single form', () => {
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
    const qty = field(/^How many/);
    expect(qty.type).toBe('number');
    expect(qty.value).toBe('1');
    expect(qty.min).toBe('1');
    expect(qty.max).toBe('50');
    expect(screen.getByText('Each gets its own asset ID')).toBeInTheDocument();
    expect(field(/^Serial no/)).toBeInTheDocument();
    expect(field(/^Asset ID/)).toBeInTheDocument();
  });

  it('is not on the Edit dialog', () => {
    const row = { id: 'a-1', code: 'TST-1', typeId: 't-mon', type: 'MONITOR', hasSpecs: false, brandModel: 'Acme View', brand: 'Acme', model: 'View', specs: null } as unknown as RegisterAssetRow;
    withQuery(<AssetFormDialog row={row} types={TYPES} onClose={noop} onDone={noop} />);
    expect(screen.queryByLabelText(/^How many/)).not.toBeInTheDocument();
  });

  it('more than one: serial numbers one per line, no typed Asset ID, and "Give to" explained as one at a time', () => {
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
    fireEvent.change(field(/^How many/), { target: { value: '3' } });
    expect(screen.queryByLabelText(/^Serial no\./)).not.toBeInTheDocument();
    expect(field(/^Serial numbers, one per line/).tagName).toBe('TEXTAREA');
    expect(screen.queryByLabelText(/^Asset ID/)).not.toBeInTheDocument();
    expect(screen.getByText(/“Give to” is for one item at a time/)).toBeInTheDocument();
  });

  it('more than one calls the bulk endpoint and names the first and last code', async () => {
    const done = jest.fn();
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={done} />);
    fillBasics();
    fireEvent.change(field(/^How many/), { target: { value: '3' } });
    fireEvent.change(field(/^Serial numbers/), { target: { value: 'SN-T-1\n SN-T-2 \nSN-T-3\n' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/asset-registry/bulk');
    expect(body).toMatchObject({ count: 3, serialNumbers: ['SN-T-1', 'SN-T-2', 'SN-T-3'], assetTypeId: 't-mon', brand: 'Acme', model: 'View 24', ownership: 'OWNED' });
    expect(body).not.toHaveProperty('serialNumber');
    expect(body).not.toHaveProperty('assetCode');
    await waitFor(() => expect(done).toHaveBeenCalledWith('Added 3: M-07 to M-09.'));
  });

  it('more than one with no serials sends none', async () => {
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
    fillBasics();
    fireEvent.change(field(/^How many/), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][1]).toMatchObject({ count: 2 });
    expect(post.mock.calls[0][1]).not.toHaveProperty('serialNumbers');
  });

  it('one item still goes to the single register endpoint', async () => {
    post.mockResolvedValue({ assetCode: 'M-07' });
    const done = jest.fn();
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={done} />);
    fillBasics();
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0][0]).toBe('/asset-registry');
    expect(post.mock.calls[0][1]).not.toHaveProperty('count');
    await waitFor(() => expect(done).toHaveBeenCalledWith('Registered M-07. Write it on the sticker.'));
  });

  it('refuses 0, 51 and fractions, a wrong number of serial lines, and the same serial twice', () => {
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
    fillBasics();
    for (const bad of ['0', '51', '2.5', '']) {
      fireEvent.change(field(/^How many/), { target: { value: bad } });
      fireEvent.click(screen.getByRole('button', { name: 'Add' }));
      expect(screen.getByText('How many is a whole number from 1 to 50.')).toBeInTheDocument();
    }
    fireEvent.change(field(/^How many/), { target: { value: '3' } });
    fireEvent.change(field(/^Serial numbers/), { target: { value: 'SN-T-1\nSN-T-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Type 3 serial numbers, one per line, or leave the box empty (2 typed).')).toBeInTheDocument();
    fireEvent.change(field(/^Serial numbers/), { target: { value: 'SN-T-1\nsn-t-1\nSN-T-3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('sn-t-1 is in the list twice.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
});
