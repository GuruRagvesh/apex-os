// Two React copies in the repo: point the code under test at the root one. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * The ticket page's photo list (Block 7 item 3b): name and size, download through the
 * authenticated API as a blob, add (with the server's limits checked first) and remove.
 * Synthetic data only.
 */
const list = jest.fn();
const upload = jest.fn();
const download = jest.fn();
const remove = jest.fn();
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), delete: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../../../../../../components/hr-management/assets/assets-api', () => {
  const actual = jest.requireActual('../../../../../../components/hr-management/assets/assets-api');
  return {
    ...actual,
    assetPhotosApi: {
      list: (...a: unknown[]) => list(...a),
      upload: (...a: unknown[]) => upload(...a),
      download: (...a: unknown[]) => download(...a),
      remove: (...a: unknown[]) => remove(...a),
    },
  };
});
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AssetTicketPhotos } from '../asset-ticket-photos';

const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const PHOTO = { id: 'p-1', fileName: 'desk.jpg', mimeType: 'image/jpeg', sizeBytes: 1_572_864, uploadedBy: 'Asha Test', createdAt: '2026-12-08T05:00:00Z', canDelete: true };
const img = (name: string, type = 'image/jpeg', size = 10) => new File([new Uint8Array(size)], name, { type });

beforeEach(() => {
  list.mockReset().mockResolvedValue([PHOTO]);
  upload.mockReset().mockResolvedValue({});
  download.mockReset().mockResolvedValue(undefined);
  remove.mockReset().mockResolvedValue({});
});

describe('AssetTicketPhotos', () => {
  it('lists name, size and who added it; Download fetches through the API (no link to the file)', async () => {
    withQuery(<AssetTicketPhotos requestId="rq-1" canAdd={false} />);
    expect(await screen.findByText('desk.jpg')).toBeInTheDocument();
    expect(screen.getByText(/1\.5 MB/)).toBeInTheDocument();
    expect(screen.getByText(/Asha Test/)).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith('rq-1');
    expect(document.querySelector('a[href]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Download desk.jpg' }));
    await waitFor(() => expect(download).toHaveBeenCalledWith('rq-1', PHOTO));
    // Not allowed to add: no picker.
    expect(screen.queryByRole('button', { name: 'Add photos' })).not.toBeInTheDocument();
  });

  it('Remove only where the server says so, and only after a yes', async () => {
    list.mockResolvedValue([PHOTO, { ...PHOTO, id: 'p-2', fileName: 'hr.png', canDelete: false }]);
    withQuery(<AssetTicketPhotos requestId="rq-1" canAdd />);
    await screen.findByText('hr.png');
    expect(screen.queryByRole('button', { name: 'Remove hr.png' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove desk.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove desk.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('rq-1', 'p-1'));
  });

  it('adding checks type, size and the 5-photo limit first, then shows one line per failed upload', async () => {
    list.mockResolvedValue([PHOTO, { ...PHOTO, id: 'p-2' }, { ...PHOTO, id: 'p-3' }]);
    upload.mockResolvedValueOnce({}).mockRejectedValueOnce(Object.assign(new Error('This photo is already on the request.'), { status: 409 }));
    withQuery(<AssetTicketPhotos requestId="rq-1" canAdd />);
    await screen.findAllByText('desk.jpg');
    fireEvent.change(screen.getByLabelText('Choose photos'), { target: { files: [img('a.jpg'), img('x.gif', 'image/gif'), img('b.jpg'), img('c.jpg')] } });
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    expect(upload.mock.calls.map((c) => (c[1] as File).name)).toEqual(['a.jpg', 'b.jpg']);
    expect(await screen.findByText('x.gif: Photos must be JPEG, PNG or WebP images.')).toBeInTheDocument();
    expect(screen.getByText('c.jpg: At most 5 photos per request.')).toBeInTheDocument();
    expect(screen.getByText('b.jpg: This photo is already on the request.')).toBeInTheDocument();
  });

  it('says so when there are no photos yet', async () => {
    list.mockResolvedValue([]);
    withQuery(<AssetTicketPhotos requestId="rq-1" canAdd={false} />);
    expect(await screen.findByText('No photos.')).toBeInTheDocument();
  });
});
