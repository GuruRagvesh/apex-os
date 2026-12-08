// Two React copies in the repo: point the code under test at the root one (same as assets-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: undefined, isLoading: false, isError: false }) }));
jest.mock('../assets/assets-api', () => ({
  assetsKeys: { story: (id: string) => ['story', id] },
  assetsApi: { addAsset: jest.fn().mockResolvedValue({ assetCode: 'L-9' }), editAsset: jest.fn().mockResolvedValue({}), nextCode: jest.fn() },
}));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AssetFormDialog } from '../assets/assets-dialogs';
import { assetsApi } from '../assets/assets-api';
import type { AssetsRegisterData, RegisterAssetRow } from '../assets/assets-types';

// Block 7 item 1: brand, model, serial, specs, warranty, condition and company on Add and Edit.
const TYPES: AssetsRegisterData['types'] = [
  { id: 't-l', label: 'LAPTOP', codePrefix: 'L', specs: true },
  { id: 't-m', label: 'MOUSE', codePrefix: 'M', specs: false },
];
const row = (over: Partial<RegisterAssetRow> = {}): RegisterAssetRow => ({
  id: 'a-1', code: 'L-1', typeId: 't-l', type: 'LAPTOP', brandModel: 'Dell 5420', specification: null, brand: 'Dell', model: '5420', serial: 'SN-1',
  specs: { cpu: 'i5', ramGb: 8, storageGb: 256, other: null }, warrantyEndsOn: null, condition: 'WORKING', entity: 'Company', ownership: 'OWNED', vendor: null,
  acquiredOn: null, cost: null, rent: null, status: 'AVAILABLE', state: 'SPARE', holder: null, since: null, allocationId: null, openRepairId: null,
  unclear: false, attention: false, chargerIncluded: false, notes: null, ...over,
});
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } });
const pick = (label: string, value: string) => fireEvent.change(screen.getByRole('combobox', { name: new RegExp(label) }), { target: { value } });

describe('Asset Add / Edit form', () => {
  beforeEach(() => jest.clearAllMocks());

  it('asks for specs only on a type that has them', () => {
    render(<AssetFormDialog types={TYPES} onClose={jest.fn()} onDone={jest.fn()} />);
    pick('Type', 't-m');
    expect(screen.queryByText('Processor')).not.toBeInTheDocument();
    expect(screen.getByText('Specification')).toBeInTheDocument();
    pick('Type', 't-l');
    expect(screen.getByText('Processor')).toBeInTheDocument();
    expect(screen.queryByText('Specification')).not.toBeInTheDocument();
  });

  it('Add sends brand, model, serial, specs, warranty, condition and company', async () => {
    const done = jest.fn();
    render(<AssetFormDialog types={TYPES} onClose={jest.fn()} onDone={done} />);
    pick('Type', 't-l');
    type('Brand', 'Lenovo');
    type('Model', 'ThinkPad E14');
    type('Serial no.', 'PF-0001');
    type('Processor', 'i5');
    type('RAM (GB)', '16');
    type('Warranty ends', '2028-03-31');
    pick('Condition', 'WORKING');
    pick('Company', 'VRN');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect((assetsApi.addAsset as jest.Mock).mock.calls[0][0]).toMatchObject({
      assetTypeId: 't-l', brand: 'Lenovo', model: 'ThinkPad E14', serialNumber: 'PF-0001', warrantyEndsOn: '2028-03-31', condition: 'WORKING', entityName: 'VRN',
      specs: { cpu: 'i5', ramGb: '16', storageGb: '', other: '' },
    });
    expect((assetsApi.addAsset as jest.Mock).mock.calls[0][0]).not.toHaveProperty('specification');
  });

  it('refuses a RAM that is not a whole number', async () => {
    render(<AssetFormDialog types={TYPES} onClose={jest.fn()} onDone={jest.fn()} />);
    pick('Type', 't-l');
    type('Brand', 'Lenovo');
    type('RAM (GB)', 'lots');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/RAM is a whole number/)).toBeInTheDocument();
    expect(assetsApi.addAsset).not.toHaveBeenCalled();
  });

  it('Edit sends only what changed', async () => {
    const done = jest.fn();
    render(<AssetFormDialog row={row()} types={TYPES} onClose={jest.fn()} onDone={done} />);
    pick('Condition', 'DAMAGED');
    type('RAM (GB)', '16');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith('L-1 saved.'));
    expect((assetsApi.editAsset as jest.Mock).mock.calls[0]).toEqual(['a-1', { condition: 'DAMAGED', specs: { cpu: 'i5', ramGb: '16', storageGb: '256', other: '' } }]);
  });

  it('an item saved before brand existed can be edited without a brand, and says what it was saved as', async () => {
    const done = jest.fn();
    render(<AssetFormDialog row={row({ brand: null, model: null, brandModel: 'HP old text' })} types={TYPES} onClose={jest.fn()} onDone={done} />);
    expect(screen.getByText(/Saved as “HP old text”/)).toBeInTheDocument();
    type('Serial no.', 'SN-2');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect((assetsApi.editAsset as jest.Mock).mock.calls[0][1]).toEqual({ serialNumber: 'SN-2' });
  });
});
