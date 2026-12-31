// Two React copies in the repo: point the code under test at the root one. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * Signing asset forms (Block 7 item 4): the employee photo, signed copies,
 * the letterhead entity and the batch send. Synthetic data only.
 */
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), put: jest.fn() }, unwrap: (p: unknown) => p }));
const mockCam: any = { status: 'idle', error: null, previewUrl: null, videoRef: { current: null }, start: jest.fn(), capture: jest.fn(), retake: jest.fn() };
jest.mock('@/components/attendance/useAttendanceCamera', () => ({ useAttendanceCamera: () => mockCam }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { SignedCopies } from '../asset-form-signature';
import { OldItemChoice } from '../../asset-forms/[id]/old-item-choice';
import { EmployeePhotoCamera, uploadEmployeePhoto } from '../employee-photo';
import { SavedSignatureControl, letterheadEntities, savedSignatureFileProblem } from '../asset-form-print';
import { signatureMethodLabel, type AssetForm, type AssetFormItem } from '../asset-form-shared';
import { NewAssetFormsBuilder } from '../new-asset-forms';

(globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const put = api.put as jest.Mock;
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => jest.clearAllMocks());

describe('signature rules', () => {
  it('missing method reads "Not recorded", never blank', () => {
    expect(signatureMethodLabel(null)).toBe('Not recorded');
    expect(signatureMethodLabel('PHOTO')).toBe('Photo');
    expect(signatureMethodLabel('UPLOADED_COPY')).toBe('Signed copy uploaded');
  });
});

describe('employee photo', () => {
  const cam = (over: any) => Object.assign(mockCam, { status: 'idle', error: null, previewUrl: null }, over);

  it('open, take, retake; no file picker and none of the old ways to sign', async () => {
    const onChange = jest.fn();
    cam({});
    const { container, rerender } = render(<EmployeePhotoCamera label="Your photo" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open camera' }));
    expect(mockCam.start).toHaveBeenCalled();
    expect(container.querySelector('input')).toBeNull();

    const photo = new Blob(['x'], { type: 'image/jpeg' });
    cam({ status: 'ready' });
    mockCam.capture.mockResolvedValueOnce(null).mockResolvedValueOnce(photo);
    rerender(<EmployeePhotoCamera label="Your photo" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take photo' }));
    await waitFor(() => expect(mockCam.capture).toHaveBeenCalledTimes(1));
    expect(onChange).not.toHaveBeenCalled(); // too dark or blurry: nothing is kept
    fireEvent.click(screen.getByRole('button', { name: 'Take photo' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(photo));

    cam({ status: 'captured', previewUrl: 'blob:me' });
    rerender(<EmployeePhotoCamera label="Your photo" onChange={onChange} />);
    expect(screen.getByRole('img', { name: 'Your photo' })).toHaveAttribute('src', 'blob:me');
    fireEvent.click(screen.getByRole('button', { name: 'Retake' }));
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(mockCam.retake).toHaveBeenCalled();
  });

  it('a blocked camera says so in form words, not punch in words', () => {
    cam({ status: 'permission-denied', error: 'Camera access was denied. Allow camera access to punch in.' });
    render(<EmployeePhotoCamera label="Your photo" onChange={jest.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/Allow the camera for Apex/);
    expect(screen.queryByText(/punch in/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('saves the photo on the form and gives its id', async () => {
    post.mockResolvedValue({ id: 'photo-9' });
    await expect(uploadEmployeePhoto('form-1', new Blob(['x']))).resolves.toBe('photo-9');
    expect(post.mock.calls[0][0]).toBe('/asset-forms/form-1/photo');
    expect((post.mock.calls[0][1] as FormData).get('photo')).toBeTruthy();
  });
});

describe('SignedCopies', () => {
  const DOC = { id: 'doc-1', fileName: 'signed.pdf', mimeType: 'application/pdf', sizeBytes: 2_097_152, uploadedBy: null, createdAt: '2026-12-08T05:00:00Z' };

  it('lists copies ("Not recorded" for a missing uploader), uploads through the authenticated API, downloads as a blob', async () => {
    const onChanged = jest.fn();
    post.mockResolvedValue({ id: 'doc-2' });
    get.mockResolvedValue({ data: new Blob(['%PDF-']) });
    (URL as any).createObjectURL = jest.fn(() => 'blob:x');
    (URL as any).revokeObjectURL = jest.fn();
    render(<SignedCopies formId="form-1" documents={[DOC]} canUpload onChanged={onChanged} />);
    expect(screen.getByText('signed.pdf')).toBeInTheDocument();
    expect(screen.getByText(/2\.0 MB · Not recorded/)).toBeInTheDocument();

    const file = new File(['%PDF-1.7'], 'scan.pdf', { type: 'application/pdf' });
    fireEvent.change(screen.getByLabelText(/Upload signed form/), { target: { files: [file] } });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(post.mock.calls[0][0]).toBe('/asset-forms/form-1/documents');
    expect((post.mock.calls[0][1] as FormData).get('file')).toBe(file);

    fireEvent.click(screen.getByRole('button', { name: 'Download signed.pdf' }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/asset-forms/form-1/documents/doc-1', { responseType: 'blob' }));
  });

  it('a file over 10 MB is refused before upload; a cancelled form has no upload', async () => {
    render(<SignedCopies formId="form-1" documents={[]} canUpload onChanged={jest.fn()} />);
    const big = new File([new Uint8Array(1)], 'big.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: 11 * 1024 * 1024 });
    fireEvent.change(screen.getByLabelText(/Upload signed form/), { target: { files: [big] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('10 MB');
    expect(post).not.toHaveBeenCalled();
    render(<SignedCopies formId="form-2" documents={[]} canUpload={false} onChanged={jest.fn()} />);
    expect(screen.getAllByText('No signed copy uploaded.')).toHaveLength(2);
  });
});

describe('letterhead', () => {
  const item = (entityName: string | null, outcome: string | null = 'ASSIGNED') => ({ entityName, outcome } as unknown as AssetFormItem);
  it('uses the entity on each asset; "Company" is the company name from Settings', () => {
    expect(letterheadEntities({ status: 'COMPLETED', items: [item('Company')] }, 'Example Org Pvt Ltd')).toEqual(['Example Org Pvt Ltd']);
    expect(letterheadEntities({ status: 'COMPLETED', items: [item('Rental Co A'), item('Company')] }, 'Example Org Pvt Ltd')).toEqual(['Rental Co A', 'Example Org Pvt Ltd']);
    expect(letterheadEntities({ status: 'SENT', items: [] }, 'Example Org Pvt Ltd')).toEqual(['Example Org Pvt Ltd']);
    expect(letterheadEntities({ status: 'SENT', items: [] }, null)).toEqual([]);
  });
});

describe('New asset forms: several people at once', () => {
  const builder = {
    people: [
      { id: 'u-1', name: 'Asha Testname', employeeCode: 'T-1', hasEmail: true, designation: 'Tester', departmentId: 'd-1', departmentName: 'Testing', role: 'EMPLOYEE', joiningDate: null, manager: 'Mira Lead' },
      { id: 'u-2', name: 'Ravi Testname', employeeCode: 'T-2', hasEmail: true, designation: 'Tester', departmentId: 'd-1', departmentName: 'Testing', role: 'EMPLOYEE', joiningDate: null, manager: 'Mira Lead' },
    ],
    stock: [
      { id: 'a-1', assetCode: 'M-1', typeKey: 'MOUSE', brandModel: 'Dell', serialNumber: 'S1', ownership: 'OWNED', entityName: 'Company' },
      { id: 'a-2', assetCode: 'M-2', typeKey: 'MOUSE', brandModel: 'Dell', serialNumber: 'S2', ownership: 'OWNED', entityName: 'Company' },
    ],
    held: [{ id: 'a-9', assetCode: 'L-9', typeKey: 'LAPTOP', brandModel: 'HP', serialNumber: null, ownership: 'OWNED', entityName: 'Company', holderId: 'u-2' }],
  };

  it('fills each issuance form from spare stock and sends one batch with the picks', async () => {
    get.mockResolvedValue(builder);
    const form = { id: 'f-1', formCode: 'AF-1', recipientName: 'Asha Testname', emailSentAt: '2026-12-08T05:00:00Z' } as AssetForm;
    post.mockResolvedValue({ batchId: 'AFB-20261208-ABC123', forms: [form, { ...form, id: 'f-2' }] });
    const onSent = jest.fn();
    withQuery(<NewAssetFormsBuilder back={{ href: '/analytics/hr/assets', label: 'Assets' }} onSent={onSent} />);

    fireEvent.click(await screen.findByRole('button', { name: /Select all 2 shown/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Mouse/ }));
    expect(screen.getByText('Form 1 of 2 · Asha Testname')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Send 2 forms/ }));

    await waitFor(() => expect(onSent).toHaveBeenCalledWith(form, 2));
    expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'ASSIGN', scope: 'MULTIPLE', recipientIds: ['u-1', 'u-2'], picks: { 'u-1': ['a-1'], 'u-2': ['a-2'] } });
  });

  it('several people, not enough spare: a person left with nothing gets no form', async () => {
    get.mockResolvedValue({ ...builder, stock: builder.stock.slice(0, 1) });
    post.mockResolvedValue({ batchId: 'B', forms: [{ id: 'f-1', formCode: 'AF-1', recipientName: 'Asha Testname', emailSentAt: 'x' } as AssetForm] });
    withQuery(<NewAssetFormsBuilder back={{ href: '/x', label: 'Assets' }} onSent={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Select all 2 shown/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Mouse/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Send form without 1 Mouse' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'ASSIGN', scope: 'MULTIPLE', recipientIds: ['u-1'], picks: { 'u-1': ['a-1'] } }));
  });

  it('return forms: only what a person holds can be ticked, and the ticked assets are sent', async () => {
    get.mockResolvedValue(builder);
    post.mockResolvedValue({ batchId: 'B', forms: [{ id: 'f-3', formCode: 'AF-3', recipientName: 'Ravi Testname', emailSentAt: null } as AssetForm] });
    withQuery(<NewAssetFormsBuilder back={{ href: '/analytics/hr/assets', label: 'Assets' }} onSent={jest.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Return' }));
    fireEvent.click(await screen.findByRole('button', { name: /Ravi Testname/ }));
    expect(screen.getByRole('button', { name: 'Ravi Testname Mouse' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tick everything they hold' }));
    expect(screen.getByText('Form 1 of 1 · Ravi Testname')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'HANDOVER', scope: 'MULTIPLE', recipientIds: ['u-2'], returns: { 'u-2': ['a-9'] } }));
  });
});

describe('New asset forms: a return or repair request', () => {
  const asset = (id: string, assetCode: string, typeKey: string) => ({ id, assetCode, typeKey, brandModel: 'Dell', serialNumber: null, ownership: 'OWNED', entityName: 'Company', holderId: 'u-1' });
  const builder = {
    people: [{ id: 'u-1', name: 'Asha Testname', employeeCode: 'T-1', hasEmail: true, designation: 'Tester', departmentId: 'd-1', departmentName: 'Testing', role: 'EMPLOYEE', joiningDate: null, manager: null }],
    stock: [], held: [asset('a-1', 'M-04', 'MOUSE'), asset('a-2', 'M-05', 'MOUSE'), asset('a-3', 'L-1', 'LAPTOP')],
  };
  const open = (returns: Array<{ id: string; code: string }>) => {
    get.mockResolvedValue(builder);
    post.mockResolvedValue({ id: 'f-1', formCode: 'AF-1', recipientName: 'Asha Testname', emailSentAt: 'x' } as AssetForm);
    withQuery(<NewAssetFormsBuilder back={{ href: '/x', label: 'ticket' }} onSent={jest.fn()} preset={{ recipientId: 'u-1', recipientName: 'Asha Testname', purposes: ['HANDOVER'], scope: 'SINGLE', assetRequestId: 'rq-1', returns }} />);
  };
  const sentWith = (returns: string[]) => waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', expect.objectContaining({ purpose: 'HANDOVER', assetRequestId: 'rq-1', returns })));

  it('opens with exactly the asset asked for ticked, not every one of its type', async () => {
    open([{ id: 'a-2', code: 'M-05' }]);
    expect(await screen.findByRole('checkbox', { name: 'M-05 from Asha Testname' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'M-04 from Asha Testname' })).not.toBeChecked();
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(screen.getAllByText('On the request')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Asha Testname Laptop' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await sentWith(['a-2']);
  });

  it('HR can change it, clear it, and ticking the type brings back what was asked for', async () => {
    open([{ id: 'a-2', code: 'M-05' }]);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'M-04 from Asha Testname' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'M-05 from Asha Testname' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear ticks' }));
    expect(screen.queryByRole('checkbox', { name: /M-05/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Asha Testname Mouse' }));
    expect(screen.getByRole('checkbox', { name: 'M-05 from Asha Testname' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'M-04 from Asha Testname' })).not.toBeChecked();
  });

  it('says when an asset on the request is no longer with the person', async () => {
    open([{ id: 'a-2', code: 'M-05' }, { id: 'gone', code: 'K-7' }]);
    expect(await screen.findByText('No longer with Asha Testname in Apex: K-7')).toBeInTheDocument();
  });
});

describe('New asset forms: custom items', () => {
  const builder = {
    people: [{ id: 'u-1', name: 'Asha Testname', employeeCode: 'T-1', hasEmail: true, designation: 'Tester', departmentId: 'd-1', departmentName: 'Testing', role: 'EMPLOYEE', joiningDate: null, manager: null }],
    stock: [{ id: 'a-1', assetCode: 'M-1', typeKey: 'MOUSE', brandModel: 'Dell', serialNumber: 'S1', ownership: 'OWNED', entityName: 'Company' }],
    held: [],
  };
  const sent = { batchId: 'B', forms: [{ id: 'f-1', formCode: 'AF-1', recipientName: 'Asha Testname', emailSentAt: 'x' } as AssetForm] };
  const open = async (preset?: any) => {
    get.mockResolvedValue(builder);
    post.mockResolvedValue(preset?.assetRequestId ? sent.forms[0] : sent);
    withQuery(<NewAssetFormsBuilder back={{ href: '/x', label: 'Assets' }} onSent={jest.fn()} preset={preset} />);
    if (!preset) fireEvent.click(await screen.findByRole('button', { name: /Asha Testname/ }));
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it.each([['Issue', 'ASSIGN'], ['Return', 'HANDOVER']])('%s: the typed item and serial number show on the form and are sent', async (tab, purpose) => {
    await open();
    fireEvent.click(screen.getByRole('radio', { name: tab }));
    fireEvent.click(await screen.findByRole('button', { name: 'Asha Testname Custom' }));
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Type the asset type of the custom item for Asha Testname.');
    expect(post).not.toHaveBeenCalled();
    type('Asset type 1 for Asha Testname', 'HDMI cable');
    type('Serial number 1 for Asha Testname', 'SN-7');
    expect(screen.getAllByText('SN-7').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose, scope: 'MULTIPLE', recipientIds: ['u-1'], custom: { 'u-1': [{ name: 'HDMI cable', serialNumber: 'SN-7' }] } }));
  });

  it('goes out without what is not spare, and tells the server what is still to give', async () => {
    const need = (key: string, count: number) => ({ key, label: key, count });
    await open({ recipientId: 'u-1', recipientName: 'Asha Testname', purposes: ['ASSIGN'], scope: 'MULTIPLE', assetRequestId: 'rq-1', needs: [need('ABC', 1), need('MOUSE', 2)] });
    expect(await screen.findByRole('alert')).toHaveTextContent('None spare: Abc, Mouse (1 short). The request stays open for it.');
    expect(screen.getByRole('button', { name: 'Add new asset: Abc' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send form without Abc and 1 Mouse' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'u-1', assetRequestId: 'rq-1', assetIds: ['a-1'], later: ['ABC', 'MOUSE'] }));
  });

  it('cannot be sent when nothing on it is spare, filled IDs or not', async () => {
    await open({ recipientId: 'u-1', recipientName: 'Asha Testname', purposes: ['ASSIGN'], scope: 'SINGLE', assetRequestId: 'rq-1', needs: [{ key: 'ABC', count: 1 }] });
    expect(await screen.findByRole('alert')).toHaveTextContent('None spare: Abc. Add a new asset to send the form.');
    const send = screen.getByRole('button', { name: 'Send forms' });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Fill asset IDs/ }));
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear ticks' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('None spare: HR adds the asset there, it fills the row and the form can go', async () => {
    let added = false;
    const abc = { id: 'n-1', assetCode: 'ABC-01', typeKey: 'ABC', brandModel: 'Test', serialNumber: null, ownership: 'OWNED', entityName: null };
    await open({ recipientId: 'u-1', recipientName: 'Asha Testname', purposes: ['ASSIGN'], scope: 'SINGLE', assetRequestId: 'rq-1', needs: [{ key: 'ABC', label: 'ABC', count: 1 }] });
    get.mockImplementation(async (url: string) => (/builder/.test(url) ? { ...builder, stock: added ? [abc] : [] }
      : /next-code/.test(url) ? { assetCode: 'ABC-01' } : { types: [{ id: 'ty-abc', label: 'ABC', codePrefix: 'ABC', hasSpecs: false }] }));
    post.mockImplementation(async (url: string) => { if (url === '/asset-registry') { added = true; return { assetCode: 'ABC-01' }; } return sent.forms[0]; });
    fireEvent.click(await screen.findByRole('button', { name: 'Add new asset: Abc' }));
    const box = await screen.findByRole('dialog', { name: 'Add asset' });
    fireEvent.change(within(box).getByLabelText(/^Brand/), { target: { value: 'Test' } });
    fireEvent.click(within(box).getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-registry', expect.objectContaining({ assetTypeId: 'ty-abc', brand: 'Test' })));
    await waitFor(() => expect(screen.queryByText('None spare')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', expect.objectContaining({ assetRequestId: 'rq-1', assetIds: ['n-1'] })));
  });

  it('will not send a custom item next to a line without an asset ID', async () => {
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Asha Testname Mouse' }));
    fireEvent.click(screen.getByRole('button', { name: 'Asha Testname Custom' }));
    type('Asset type 1 for Asha Testname', 'HDMI cable');
    fireEvent.click(screen.getByRole('checkbox', { name: /Fill asset IDs/ }));
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Pick an asset ID for Asha Testname's Mouse");
    expect(post).not.toHaveBeenCalled();
  });

  it('an "Other" item from a ticket comes in as a custom item, ready to send', async () => {
    await open({ recipientId: 'u-1', recipientName: 'Asha Testname', purposes: ['ASSIGN'], scope: 'SINGLE', assetRequestId: 'req-1', needs: [{ key: 'HDMI CABLE', count: 1, custom: 'HDMI cable' }] });
    expect(await screen.findByLabelText('Asset type 1 for Asha Testname')).toHaveValue('HDMI cable');
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'ASSIGN', scope: 'SINGLE', recipientId: 'u-1', assetRequestId: 'req-1', custom: [{ name: 'HDMI cable' }] }));
  });

  const ticket = { recipientId: 'u-1', recipientName: 'Asha Testname', purposes: ['ASSIGN'], scope: 'MULTIPLE', assetRequestId: 'req-1' };
  const asked = [{ key: 'HDMI CABLE', count: 2, custom: 'HDMI cable' }, { key: 'USB', count: 3, custom: 'USB' }, { key: 'ADAPTER', count: 1, custom: 'Adapter' }];
  const line = (n: number) => [`Asset type ${n} for Asha Testname`, `Number ${n} for Asha Testname`].map((label) => (screen.getByLabelText(label) as HTMLInputElement).value);
  const pieces = ['HDMI cable', 'HDMI cable', 'USB', 'USB', 'USB', 'Adapter'].map((name) => ({ name }));

  it('three items on the ticket are three filled lines with their numbers, and every piece is sent', async () => {
    await open({ ...ticket, needs: asked });
    await screen.findByLabelText('Asset type 1 for Asha Testname');
    expect([line(1), line(2), line(3)]).toEqual([['HDMI cable', '2'], ['USB', '3'], ['Adapter', '1']]);
    expect(screen.queryByLabelText('Asset type 4 for Asha Testname')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'ASSIGN', scope: 'MULTIPLE', recipientId: 'u-1', assetRequestId: 'req-1', custom: pieces }));
  });

  it('pressing Issue again keeps the lines; after Clear ticks, ticking Custom brings them back', async () => {
    await open({ ...ticket, needs: asked });
    await screen.findByLabelText('Asset type 3 for Asha Testname');
    fireEvent.click(screen.getByRole('radio', { name: 'Issue' }));
    expect(line(2)).toEqual(['USB', '3']);
    fireEvent.click(screen.getByRole('button', { name: 'Clear ticks' }));
    expect(screen.queryByLabelText('Asset type 1 for Asha Testname')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Asha Testname Custom' }));
    expect(line(1)).toEqual(['HDMI cable', '2']);
  });

  it('a listed type takes a spare asset next to the custom lines', async () => {
    await open({ ...ticket, needs: [{ key: 'MOUSE', count: 1 }, asked[2]] });
    await screen.findByLabelText('Asset type 1 for Asha Testname');
    expect(screen.getByRole('button', { name: 'Asha Testname Mouse' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'ASSIGN', scope: 'MULTIPLE', recipientId: 'u-1', assetRequestId: 'req-1', assetIds: ['a-1'], custom: [{ name: 'Adapter' }] }));
  });

  it('a custom item someone already holds adds no second line; spare ones are used first', async () => {
    const usb = { id: 'a-5', assetCode: 'OTH-1', typeKey: 'USB', brandModel: 'USB', serialNumber: null, ownership: 'OWNED', entityName: 'Company' };
    const before = { stock: builder.stock, held: builder.held };
    Object.assign(builder, { held: [{ ...usb, id: 'a-6', assetCode: 'OTH-2', holderId: 'u-2' }] });
    await open({ ...ticket, needs: [asked[1]] });
    await screen.findByLabelText('Asset type 1 for Asha Testname');
    expect(line(1)).toEqual(['USB', '3']);
    expect(screen.getByRole('button', { name: 'Asha Testname Usb' })).toHaveAttribute('aria-pressed', 'false');
    cleanup();
    Object.assign(builder, { stock: [...before.stock, usb] });
    await open({ ...ticket, needs: [asked[1]] });
    await screen.findByLabelText('Asset type 1 for Asha Testname');
    expect(line(1)).toEqual(['USB', '2']);
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', expect.objectContaining({ assetIds: ['a-5'], custom: [{ name: 'USB' }, { name: 'USB' }] })));
    Object.assign(builder, before);
  });

  it('a number of 0 is refused; each piece has its own serial number box', async () => {
    await open({ ...ticket, needs: [asked[2]] });
    await screen.findByLabelText('Asset type 1 for Asha Testname');
    type('Number 1 for Asha Testname', '0');
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Type how many Adapter for Asha Testname, from 1 to 25.');
    expect(post).not.toHaveBeenCalled();
    type('Number 1 for Asha Testname', '2');
    type('Serial number 1, piece 2, for Asha Testname', 'SN-B');
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', expect.objectContaining({ custom: [{ name: 'Adapter' }, { name: 'Adapter', serialNumber: 'SN-B' }] })));
  });
});

describe('saved signature: upload an image instead of drawing', () => {
  const picture = (name: string, type: string, bytes = 10) => {
    const file = new File([new Uint8Array(bytes)], name, { type });
    return file;
  };
  const sized = (file: File, size: number) => { Object.defineProperty(file, 'size', { value: size }); return file; };

  it('checks type and size before sending: PNG or JPEG, 200 KB at most', () => {
    expect(savedSignatureFileProblem(picture('s.png', 'image/png'))).toBeNull();
    expect(savedSignatureFileProblem(picture('s.jpg', 'image/jpeg'))).toBeNull();
    expect(savedSignatureFileProblem(picture('s.gif', 'image/gif'))).toMatch(/PNG or JPG/);
    expect(savedSignatureFileProblem(picture('s.pdf', 'application/pdf'))).toMatch(/PNG or JPG/);
    expect(savedSignatureFileProblem(sized(picture('big.png', 'image/png'), 200 * 1024 + 1))).toMatch(/200 KB/);
    expect(savedSignatureFileProblem(sized(picture('ok.png', 'image/png'), 200 * 1024))).toBeNull();
    expect(savedSignatureFileProblem(sized(picture('empty.png', 'image/png'), 0))).toMatch(/empty/);
  });

  const openDialog = async () => {
    get.mockResolvedValue(null);
    (URL as any).createObjectURL = jest.fn(() => 'blob:preview');
    (URL as any).revokeObjectURL = jest.fn();
    withQuery(<SavedSignatureControl use={false} onUse={jest.fn()} canUse />);
    fireEvent.click(await screen.findByRole('button', { name: /Save my signature/ }));
    return screen.getByRole('dialog');
  };

  it('offers Draw and Upload as native radios; Upload shows a PNG/JPEG file picker', async () => {
    await openDialog();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((radio) => (radio as HTMLInputElement).value)).toEqual(['DRAW', 'UPLOAD']);
    expect(screen.getByRole('radio', { name: /Draw/ })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /Upload an image \(PNG or JPG, up to 200 KB\)/ }));
    const input = screen.getByLabelText(/Choose an image/) as HTMLInputElement;
    expect(input.type).toBe('file');
    expect(input.accept).toBe('image/png,image/jpeg');
    expect(screen.getByRole('button', { name: 'Save signature' })).toBeDisabled();
  });

  it('a wrong type or a file over 200 KB is refused before upload, with no preview', async () => {
    await openDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Upload an image/ }));
    fireEvent.change(screen.getByLabelText(/Choose an image/), { target: { files: [picture('s.gif', 'image/gif')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('PNG or JPG');
    fireEvent.change(screen.getByLabelText(/Choose an image/), { target: { files: [sized(picture('big.jpg', 'image/jpeg'), 300 * 1024)] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('200 KB');
    expect(screen.queryByRole('img', { name: /Preview/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save signature' })).toBeDisabled();
    expect(put).not.toHaveBeenCalled();
  });

  it('a good image shows a preview and is sent through the same PUT as a drawn one', async () => {
    put.mockResolvedValue({ id: 'sig-2' });
    await openDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Upload an image/ }));
    const file = picture('my-signature.jpg', 'image/jpeg');
    fireEvent.change(screen.getByLabelText(/Choose an image/), { target: { files: [file] } });
    expect(await screen.findByRole('img', { name: 'Preview of my-signature.jpg' })).toHaveAttribute('src', 'blob:preview');
    fireEvent.click(screen.getByRole('button', { name: 'Save signature' }));
    await waitFor(() => expect(put).toHaveBeenCalled());
    expect(put.mock.calls[0][0]).toBe('/asset-forms/signatures/me');
    expect((put.mock.calls[0][1] as FormData).get('file')).toBe(file);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  });

  it('shows the server message when the upload is refused', async () => {
    put.mockRejectedValue({ response: { data: { message: 'The signature must be a PNG or JPEG picture.' } } });
    await openDialog();
    fireEvent.click(screen.getByRole('radio', { name: /Upload an image/ }));
    fireEvent.change(screen.getByLabelText(/Choose an image/), { target: { files: [picture('s.png', 'image/png')] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Save signature' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The signature must be a PNG or JPEG picture.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

it('no new one spare: the employee picks Return it or Keep using it, nothing chosen at first', () => {
  const onChange = jest.fn();
  const { rerender } = render(<OldItemChoice type="Mouse" code="M-05" value={undefined} onChange={onChange} />);
  for (const name of ['Return it', 'Keep using it']) expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(screen.getByRole('button', { name: 'Keep using it' }));
  expect(onChange).toHaveBeenCalledWith('KEEP');
  rerender(<OldItemChoice type="Mouse" code="M-05" value="KEEP" onChange={onChange} />);
  expect(screen.getByRole('button', { name: 'Keep using it' })).toHaveAttribute('aria-pressed', 'true');
});
