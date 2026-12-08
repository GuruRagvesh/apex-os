// Two React copies in the repo: point the code under test at the root one. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * Asset form statuses PRINTED and SIGNED_COPY_RECEIVED (Block 7 item 4 follow-up):
 * labels, which actions each status allows, and HR checking a signed copy. Synthetic data only.
 */
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), put: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
import { fireEvent, render, screen } from '@testing-library/react';
import { AssetFormStatusBadge, assetFormStatusLabel, heldItems, isAwaitingEmployee, isOpenFormStatus, type AssetFormItem } from '../asset-form-shared';
import { OpenAssetForm } from '../waiting-form-dialog';
import { SignedCopyCheck } from '../../asset-forms/[id]/signed-copy-check';

beforeEach(() => jest.clearAllMocks());

describe('status labels', () => {
  it('reads the design labels for the paper statuses; unknown or missing never blank', () => {
    expect(assetFormStatusLabel('PRINTED')).toBe('Printed · waiting for signatures');
    expect(assetFormStatusLabel('SIGNED_COPY_RECEIVED')).toBe('Signed copy uploaded');
    expect(assetFormStatusLabel('SENT')).toBe('Waiting for employee');
    expect(assetFormStatusLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW');
    expect(assetFormStatusLabel('')).toBe('Not recorded');
  });

  it('the badge is amber (warning), never red, for both paper statuses', () => {
    const { rerender } = render(<AssetFormStatusBadge status="PRINTED" />);
    expect(screen.getByText('Printed · waiting for signatures')).toHaveClass('apex-badge-warning');
    rerender(<AssetFormStatusBadge status="SIGNED_COPY_RECEIVED" />);
    expect(screen.getByText('Signed copy uploaded')).toHaveClass('apex-badge-warning');
    expect(screen.getByText('Signed copy uploaded').className).not.toMatch(/danger/);
  });
});

describe('what each status allows (same rule as the server)', () => {
  it('open (online submit, HR cancel): SENT, PRINTED, SIGNED_COPY_RECEIVED', () => {
    expect(['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED', 'COMPLETED', 'CANCELLED'].filter(isOpenFormStatus)).toEqual(['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED']);
  });
  it('waiting for the employee (send again, quick pop-up): SENT and PRINTED', () => {
    expect(['SENT', 'PRINTED', 'SIGNED_COPY_RECEIVED', 'SUBMITTED', 'COMPLETED', 'CANCELLED'].filter(isAwaitingEmployee)).toEqual(['SENT', 'PRINTED']);
  });
  it('held items are the active ones', () => {
    const item = (id: string, active?: boolean) => ({ id, assetCode: id, active } as unknown as AssetFormItem);
    expect(heldItems({ items: [item('L-1', true), item('L-2', false), item('L-3')] }).map((x) => x.id)).toEqual(['L-1']);
  });
  it('HR opens a printed form in the pop-up, and a form with a signed copy on its page', () => {
    const { rerender } = render(<OpenAssetForm form={{ id: 'f-1', status: 'PRINTED' }}>Open</OpenAssetForm>);
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
    rerender(<OpenAssetForm form={{ id: 'f-1', status: 'SIGNED_COPY_RECEIVED' }}>Check copy</OpenAssetForm>);
    expect(screen.getByRole('link', { name: 'Check copy' })).toHaveAttribute('href', '/asset-forms/f-1');
  });
});

describe('SignedCopyCheck (HR)', () => {
  it('no held assets: an optional remark and one button that completes the form', () => {
    const onComplete = jest.fn();
    const onRemark = jest.fn();
    render(<SignedCopyCheck held={[]} recipientName="Asha Testname" remark="" onRemark={onRemark} busy={false} onComplete={onComplete} />);
    expect(screen.getByRole('heading', { name: /Check the signed copy/ })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Admin remark/), { target: { value: 'Both signatures present' } });
    expect(onRemark).toHaveBeenCalledWith('Both signatures present');
    fireEvent.click(screen.getByRole('button', { name: /complete form/ }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('assets still held for the employee: explains why and offers no complete button; a missing code reads "Not recorded"', () => {
    const held = [{ id: 'i1', assetCode: 'L-7', active: true }, { id: 'i2', assetCode: null, active: true }] as unknown as AssetFormItem[];
    render(<SignedCopyCheck held={held} recipientName="Asha Testname" remark="" onRemark={jest.fn()} busy={false} onComplete={jest.fn()} />);
    expect(screen.getByText(/still held for Asha Testname \(L-7, Not recorded\)/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /complete form/ })).not.toBeInTheDocument();
  });

  it('while saving the button is disabled', () => {
    render(<SignedCopyCheck held={[]} recipientName="Asha Testname" remark="" onRemark={jest.fn()} busy onComplete={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  });
});
