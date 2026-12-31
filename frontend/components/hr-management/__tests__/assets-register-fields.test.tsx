// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
// The New asset forms page opens through the router (it is a page now, not a pop-up).
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), forward: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() };
jest.mock('next/navigation', () => ({ ...jest.requireActual('next/navigation'), useRouter: () => mockRouter }));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { AssetsRegister, chipSpec } from '../assets/assets-register';
import { AssetFormDialog, ItemDetails } from '../assets/assets-dialogs';
import { specsLine } from '../assets/assets-ui';
import { chooseOption, optionLabels, selectedLabel } from '../../../__tests__/helpers/select-helpers';
import type { AssetsCan, AssetsRegisterData, RegisterAssetRow } from '../assets/assets-types';

// Synthetic rows only: invented item codes, brands and serials.
const CAN: AssetsCan = { register: true, stockActions: true, adminActions: false };
const row = (over: Partial<RegisterAssetRow> = {}): RegisterAssetRow => ({
  id: 'a-1', code: 'TST-1', typeId: 't-lap', type: 'LAPTOP', hasSpecs: true, brandModel: 'Acme Book 14', brand: 'Acme', model: 'Book 14', specification: null,
  specs: { cpu: 'Core X5', ramGb: '16', storageGb: '512' }, serial: 'SN-TEST-001', warrantyEndsOn: '2027-03-31', condition: 'GOOD', entityName: 'Company',
  ownership: 'OWNED', vendor: null, acquiredOn: null, cost: null, rent: null, status: 'AVAILABLE', state: 'SPARE', holder: null, since: null,
  allocationId: null, openRepairId: null, unclear: false, attention: false, chargerIncluded: false, notes: null, ...over,
});
/** An older row: only the typed "Brand / model", none of the register fields. */
const legacy = row({
  id: 'a-2', code: 'TST-2', typeId: 't-mon', type: 'MONITOR', hasSpecs: false, brandModel: 'Old Typed Name', brand: null, model: null, specs: null,
  serial: null, warrantyEndsOn: null, condition: null, entityName: null,
});
const TYPES: AssetsRegisterData['types'] = [{ id: 't-lap', label: 'LAPTOP', codePrefix: 'L', hasSpecs: true }, { id: 't-mon', label: 'MONITOR', codePrefix: 'M', hasSpecs: false }];
const REG: AssetsRegisterData = { view: 'asset', assets: [row(), legacy], people: [], attentionCount: 0, total: 2, can: CAN, types: TYPES };
const noop = () => undefined;
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const post = api.post as jest.Mock;
const patch = api.patch as jest.Mock;
const get = api.get as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  get.mockResolvedValue({ prefix: 'L', assetCode: 'L-7' });
  post.mockResolvedValue({ assetCode: 'L-7' });
  patch.mockResolvedValue({});
});

describe('register columns for the register fields', () => {
  it('shows serial, specs, condition, entity and warranty, and "—" (never 0 or blank) when not recorded', () => {
    withQuery(<AssetsRegister data={REG} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    const head = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(head).toEqual(expect.arrayContaining(['Brand / model', 'Spec', 'Condition', 'Entity', 'Warranty']));
    expect(head).not.toContain('Serial no.');
    const cells = (code: string) => {
      const tr = screen.getByText(code).closest('tr')!;
      const at = (label: string) => within(tr).getAllByRole('cell')[head.indexOf(label)].textContent;
      return at;
    };
    const full = cells('TST-1');
    // The serial sits under brand / model (as #284 drew it).
    expect(full('Brand / model')).toBe('Acme Book 14S/N SN-TEST-001');
    expect(full('Spec')).toBe('Core X5 · 16 GB RAM · 512 GB');
    expect(full('Condition')).toBe('Good');
    expect(full('Entity')).toBe('Company');
    expect(full('Warranty')).toBe('31 Mar 2027');
    const old = cells('TST-2');
    for (const label of ['Spec', 'Condition', 'Entity', 'Warranty']) expect(old(label)).toBe('—');
    expect(old('Brand / model')).toBe('Old Typed Name');
  });
});

describe('register status and warranty flags', () => {
  const tr = (code: string) => screen.getByText(code).closest('tr')!;
  it('a damaged item gets a red "Damaged" tag next to its status; others do not', () => {
    const data = { ...REG, assets: [row({ condition: 'DAMAGED' }), row({ id: 'a-3', code: 'TST-3', condition: 'FAIR' }), legacy] };
    withQuery(<AssetsRegister data={data} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    const tag = within(tr('TST-1')).getByText('Damaged', { selector: 'span' });
    expect(tag.tagName).toBe('SPAN');
    expect(tag.className).toMatch(/\br\b/);
    expect(within(tr('TST-3')).queryByText('Damaged')).not.toBeInTheDocument();
    expect(within(tr('TST-2')).queryByText('Damaged')).not.toBeInTheDocument();
  });
  it('a warranty in the past reads "ended"; a future one and a missing one do not', () => {
    const data = { ...REG, assets: [row({ warrantyEndsOn: '2020-01-31' }), row({ id: 'a-3', code: 'TST-3', warrantyEndsOn: '2999-12-31' }), legacy] };
    withQuery(<AssetsRegister data={data} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    expect(within(tr('TST-1')).getByText('31 Jan 2020')).toBeInTheDocument();
    expect(within(tr('TST-1')).getByText('ended')).toBeInTheDocument();
    expect(within(tr('TST-3')).getByText('31 Dec 2999')).toBeInTheDocument();
    expect(within(tr('TST-3')).queryByText('ended')).not.toBeInTheDocument();
    expect(within(tr('TST-2')).queryByText('ended')).not.toBeInTheDocument();
  });
});

describe('item story details', () => {
  it('lists every register field, "Not recorded" for the missing ones', () => {
    const { unmount } = render(<ItemDetails row={row()} />);
    const list = screen.getByLabelText('Item details');
    expect(within(list).getByText('Acme')).toBeInTheDocument();
    expect(within(list).getByText('SN-TEST-001')).toBeInTheDocument();
    expect(within(list).getByText('31 Mar 2027')).toBeInTheDocument();
    expect(within(list).queryByText('Not recorded')).not.toBeInTheDocument();
    unmount();
    render(<ItemDetails row={legacy} />);
    expect(within(screen.getByLabelText('Item details')).getAllByText('Not recorded')).toHaveLength(7);
  });
  it('a rental company typed by hand shows by name in the story and the register', () => {
    const odd = row({ entityName: 'Some Other Co' });
    const { unmount } = render(<ItemDetails row={odd} />);
    expect(within(screen.getByLabelText('Item details')).getByText('Some Other Co')).toBeInTheDocument();
    unmount();
    withQuery(<AssetsRegister data={{ ...REG, assets: [odd] }} view="asset" attention={false} onView={noop} onAttention={noop} onDownload={noop} downloading={false} onDone={noop} />);
    expect(screen.getByText('Some Other Co')).toBeInTheDocument();
  });

  it('falls back to the older specification text when no specs are recorded', () => {
    render(<ItemDetails row={row({ specs: null, specification: '24 inch, HDMI' })} />);
    expect(screen.getByText('24 inch, HDMI')).toBeInTheDocument();
  });
  it('writes specs on one line', () => {
    expect(specsLine({ cpu: 'Core X5', ramGb: '8', storageGb: '1 TB', other: 'Backlit keys' })).toBe('Core X5 · 8 GB RAM · 1 TB · Backlit keys');
    expect(specsLine({})).toBeNull();
    expect(specsLine(null)).toBeNull();
  });
});

describe('Add asset dialog', () => {
  const open = () => withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={noop} />);
  const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;

  it('asks for specs only for a type that has them', () => {
    open();
    chooseOption('Type', 'MONITOR (M-)');
    expect(screen.queryByLabelText(/^Processor/)).not.toBeInTheDocument();
    expect(field(/^Specification/)).toBeInTheDocument();
    chooseOption('Type', 'LAPTOP (L-)');
    expect(field(/^Processor/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Specification/)).not.toBeInTheDocument();
  });

  it('sends brand, model, serial, specs, warranty, condition and entity', async () => {
    const done = jest.fn();
    withQuery(<AssetFormDialog types={TYPES} onClose={noop} onDone={done} />);
    chooseOption('Type', 'LAPTOP (L-)');
    fireEvent.change(field(/^Brand/), { target: { value: ' Acme ' } });
    fireEvent.change(field(/^Model/), { target: { value: 'Book 14' } });
    fireEvent.change(field(/^Serial no/), { target: { value: 'SN-TEST-002' } });
    fireEvent.change(field(/^Processor/), { target: { value: 'Core X5' } });
    fireEvent.change(field(/^RAM/), { target: { value: '16' } });
    fireEvent.change(field(/^Warranty ends/), { target: { value: '2028-01-31' } });
    chooseOption('Condition', 'New');
    chooseOption('Entity', 'Dot & Dash');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const [url, body] = post.mock.calls[0];
    expect(url).toBe('/asset-registry');
    expect(body).toMatchObject({
      assetTypeId: 't-lap', brand: ' Acme ', model: 'Book 14', serialNumber: 'SN-TEST-002', specs: { cpu: 'Core X5', ramGb: '16' },
      warrantyEndsOn: '2028-01-31', condition: 'NEW', entityName: 'Dot & Dash', ownership: 'OWNED',
    });
    expect(body).not.toHaveProperty('brandModel');
    await waitFor(() => expect(done).toHaveBeenCalledWith('Registered L-7. Write it on the sticker.'));
  });

  it('entity lists the known companies, "Not recorded" and another company', () => {
    open();
    expect(optionLabels('Entity')).toEqual(['Not recorded', 'Company', 'VRN', 'Dot & Dash', 'Other company']);
  });

  it('needs a brand or a model', () => {
    open();
    chooseOption('Type', 'MONITOR (M-)');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByText('Add the brand or the model.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('Edit asset dialog', () => {
  const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;

  it('is pre-filled from the row and sends only what changed', async () => {
    withQuery(<AssetFormDialog row={row()} types={TYPES} onClose={noop} onDone={noop} />);
    expect(field(/^Brand/).value).toBe('Acme');
    expect(field(/^Serial no/).value).toBe('SN-TEST-001');
    expect(field(/^Processor/).value).toBe('Core X5');
    expect(field(/^Warranty ends/).value).toBe('2027-03-31');
    expect(selectedLabel('Condition')).toBe('Good');
    chooseOption('Condition', 'Damaged');
    chooseOption('Entity', 'Not recorded');
    fireEvent.change(field(/^Storage/), { target: { value: '1024' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][0]).toBe('/asset-registry/a-1');
    expect(patch.mock.calls[0][1]).toEqual({ condition: 'DAMAGED', entityName: null, specs: { cpu: 'Core X5', ramGb: '16', storageGb: '1024' } });
  });

  it('an older row keeps its typed name: brand is optional and "Not recorded" is the empty condition', async () => {
    const close = jest.fn();
    withQuery(<AssetFormDialog row={legacy} types={TYPES} onClose={close} onDone={noop} />);
    expect(screen.getByText(/Saved as “Old Typed Name”/)).toBeInTheDocument();
    expect(optionLabels('Condition')).toContain('Not recorded');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('Edit asset: a new type and another rental company', () => {
  const field = (name: RegExp) => screen.getByLabelText(name) as HTMLInputElement;
  it('sends the typed names', async () => {
    withQuery(<AssetFormDialog row={row()} types={TYPES} onClose={noop} onDone={noop} />);
    chooseOption('Type', '+ New type');
    fireEvent.change(field(/^New type name/), { target: { value: 'Tablet' } });
    chooseOption('Entity', 'Other company');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Type the company name.')).toBeInTheDocument();
    fireEvent.change(field(/^Company name/), { target: { value: 'Rentex' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][1]).toMatchObject({ assetTypeName: 'Tablet', entityName: 'Rentex' });
    expect(patch.mock.calls[0][1]).not.toHaveProperty('assetTypeId');
  });

  it('opens a saved rental company as typed', () => {
    withQuery(<AssetFormDialog row={row({ entityName: 'Rentex' })} types={TYPES} onClose={noop} onDone={noop} />);
    expect(field(/^Company name/)).toHaveValue('Rentex');
  });
});

describe('By person chips (pixel pass)', () => {
  it('writes a computer as brand · processor · RAM, like the design', () => {
    expect(chipSpec(row({ specs: { cpu: 'i5 12th gen', ramGb: '16', storageGb: '512' } }))).toBe('Acme · i5 12G · 16GB');
    expect(chipSpec(row({ specs: { cpu: 'Core X5', ramGb: 'unknown' } }))).toBe('Acme · Core X5 · unknown');
  });

  it('falls back to the typed name when brand or processor is not recorded', () => {
    expect(chipSpec(legacy)).toBeNull();
    expect(chipSpec(row({ specs: null }))).toBeNull();
  });
});
