// Two React copies in the repo: point the code under test at the root one. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * Signing asset forms (Block 7 item 4): the three ways to sign, signed copies,
 * the letterhead entity and the batch send. Synthetic data only.
 */
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), put: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { EMPTY_SIGNATURE, SIGNATURE_DATA_URL_LIMIT, SignatureFields, SignedCopies, signatureBody, signatureProblem } from '../asset-form-signature';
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
  it('needs a drawing for Draw, the same name for Type, nothing extra for the tick box', () => {
    expect(signatureProblem(EMPTY_SIGNATURE, 'Asha Testname')).toBeNull();
    expect(signatureProblem({ method: 'DRAWN', image: null, typedName: '' }, 'Asha Testname')).toMatch(/Draw your signature/);
    expect(signatureProblem({ method: 'DRAWN', image: `data:image/png;base64,${'A'.repeat(SIGNATURE_DATA_URL_LIMIT)}`, typedName: '' }, 'x')).toMatch(/too detailed/);
    expect(signatureProblem({ method: 'TYPED', image: null, typedName: 'Someone Else' }, 'Asha Testname')).toMatch(/exactly/);
    expect(signatureProblem({ method: 'TYPED', image: null, typedName: ' asha  testname ' }, 'Asha Testname')).toBeNull();
    expect(signatureBody({ method: 'TYPED', image: 'ignored', typedName: ' Asha Testname ' })).toEqual({ method: 'TYPED', typedName: 'Asha Testname' });
    expect(signatureBody({ method: 'DRAWN', image: 'data:image/png;base64,AAAA', typedName: 'x' })).toEqual({ method: 'DRAWN', image: 'data:image/png;base64,AAAA' });
    expect(signatureBody(EMPTY_SIGNATURE)).toEqual({ method: 'TICK_BOX' });
  });
  it('missing method reads "Not recorded", never blank', () => {
    expect(signatureMethodLabel(null)).toBe('Not recorded');
    expect(signatureMethodLabel('UPLOADED_COPY')).toBe('Signed copy uploaded');
  });
});

describe('SignatureFields', () => {
  it('three native radios (keyboard reachable); Draw shows the box with Clear, Type shows the name field', () => {
    const onChange = jest.fn();
    const { rerender } = render(<SignatureFields choice={EMPTY_SIGNATURE} enteredName="Asha Testname" onChange={onChange} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((radio) => (radio as HTMLInputElement).value)).toEqual(['DRAWN', 'TYPED', 'TICK_BOX']);
    expect(screen.getByRole('radio', { name: /Tick box only/ })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: /Draw/ }));
    expect(onChange).toHaveBeenCalledWith({ ...EMPTY_SIGNATURE, method: 'DRAWN' });

    rerender(<SignatureFields choice={{ ...EMPTY_SIGNATURE, method: 'DRAWN' }} enteredName="Asha Testname" onChange={onChange} />);
    expect(screen.getByRole('img', { name: 'Signature box' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Clear/ })).toBeDisabled();
    expect(screen.getByText(/Using a keyboard\? Choose “Type my name”/)).toBeInTheDocument();

    rerender(<SignatureFields choice={{ ...EMPTY_SIGNATURE, method: 'TYPED' }} enteredName="Asha Testname" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText(/Your name as signature/), { target: { value: 'Asha Testname' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_SIGNATURE, method: 'TYPED', typedName: 'Asha Testname' });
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

  it('return forms: only what a person holds can be ticked, and no picks are sent', async () => {
    get.mockResolvedValue(builder);
    post.mockResolvedValue({ batchId: 'B', forms: [{ id: 'f-3', formCode: 'AF-3', recipientName: 'Ravi Testname', emailSentAt: null } as AssetForm] });
    withQuery(<NewAssetFormsBuilder back={{ href: '/analytics/hr/assets', label: 'Assets' }} onSent={jest.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Return' }));
    fireEvent.click(await screen.findByRole('button', { name: /Ravi Testname/ }));
    expect(screen.getByRole('button', { name: 'Ravi Testname Mouse' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tick everything they hold' }));
    expect(screen.getByText('Form 1 of 1 · Ravi Testname')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Send 1 form/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/asset-forms', { purpose: 'HANDOVER', scope: 'MULTIPLE', recipientIds: ['u-2'] }));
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
