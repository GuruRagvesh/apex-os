// Two React copies in the repo: point the code under test at the root one. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), delete: jest.fn() }, unwrap: (p: unknown) => p }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { assetPhotosApi } from '../../../../../../components/hr-management/assets/assets-api';
import { ReportDamageDialog } from '../report-damage-dialog';

describe('Report damage', () => {
  it('needs only the note; the photo is optional', async () => {
    const send = jest.spyOn(assetPhotosApi, 'reportDamage').mockResolvedValue({} as any);
    const onDone = jest.fn();
    render(<ReportDamageDialog requestId="rq-1" onClose={jest.fn()} onDone={onDone} />);
    const button = screen.getByRole('button', { name: 'Send to HR' });
    fireEvent.click(button);
    expect(screen.getByRole('alert')).toHaveTextContent('Say what is damaged.');
    fireEvent.change(screen.getByLabelText(/What is damaged/), { target: { value: ' Plate is cracked ' } });
    fireEvent.click(button);
    await waitFor(() => expect(send).toHaveBeenCalledWith('rq-1', null, 'Plate is cracked'));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });
  it('sends the photo too when there is one', async () => {
    const send = jest.spyOn(assetPhotosApi, 'reportDamage').mockResolvedValue({} as any);
    const onDone = jest.fn();
    render(<ReportDamageDialog requestId="rq-1" onClose={jest.fn()} onDone={onDone} />);
    const button = screen.getByRole('button', { name: 'Send to HR' });
    fireEvent.change(screen.getByLabelText(/What is damaged/), { target: { value: ' Plate is cracked ' } });
    const photo = new File(['x'], 'plate.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/Photo/), { target: { files: [photo] } });
    fireEvent.click(button);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(send).toHaveBeenCalledWith('rq-1', photo, 'Plate is cracked');
  });
});
