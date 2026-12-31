// Two React copies in the repo: point the code under test at the root one. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn() }, unwrap: (value: unknown) => value }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { ChangeAssetDialog } from '../change-asset-dialog';

const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const USB = { assetId: 'usb', assetCode: 'OTH-05', assetType: 'USB' };
const held = [
  { id: 'usb', assetCode: 'OTH-05', assetType: 'USB', brandModel: null },
  { id: 'mouse', assetCode: 'M-05', assetType: 'Mouse', brandModel: 'DELL' },
  { id: 'cable', assetCode: 'OTH-01', assetType: 'HDMI cable', brandModel: null, onForm: 'AF-9' },
  { id: 'fix', assetCode: 'L-11', assetType: 'Laptop', brandModel: null, inRepair: true },
];
const show = (props: Partial<Parameters<typeof ChangeAssetDialog>[0]> = {}) => {
  const onDone = jest.fn();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ChangeAssetDialog requestId="rq-1" kind="TRANSFER" items={[USB]} approved onClose={jest.fn()} onDone={onDone} {...props} /></QueryClientProvider>);
  return onDone;
};
beforeEach(() => { jest.clearAllMocks(); get.mockResolvedValue({ held }); });

it('offers only assets that are free to pick, says it is once, and saves the pick', async () => {
  post.mockResolvedValue({});
  const onDone = show();
  expect(screen.getByText('You can do this only once on this ticket. HR will need to approve it again.')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('radio', { name: 'M-05 · Mouse · DELL' }));
  expect(screen.getAllByRole('radio')).toHaveLength(1);
  expect(screen.queryByText(/OTH-01|L-11/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Change asset' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(post).toHaveBeenCalledWith('/asset-tickets/rq-1/change-asset', { changes: [{ from: 'usb', to: 'mouse' }] });
});

it('needs a pick, and shows what the server says', async () => {
  show();
  await screen.findByRole('radio', { name: 'M-05 · Mouse · DELL' });
  fireEvent.click(screen.getByRole('button', { name: 'Change asset' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Pick another asset first.');
  expect(post).not.toHaveBeenCalled();
});

it('nothing else to pick: says so and cannot be sent', async () => {
  get.mockResolvedValue({ held: [held[0], held[2]] });
  show();
  expect(await screen.findByText('You have no other asset to pick.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Change asset' })).toBeDisabled();
});

it('several assets on the ticket: first which one, then what instead', async () => {
  post.mockResolvedValue({});
  const onDone = show({ kind: 'REPLACE', approved: false, items: [USB, { assetId: 'old', assetCode: 'S-1', assetType: 'Monitor' }] });
  fireEvent.click(await screen.findByRole('radio', { name: 'S-1 · Monitor' }));
  fireEvent.click(screen.getByRole('radio', { name: 'M-05 · Mouse · DELL' }));
  expect(screen.getByText('Change to M-05')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Change asset' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(post).toHaveBeenCalledWith('/asset-tickets/rq-1/change-asset', { changes: [{ from: 'old', to: 'mouse' }] });
});
