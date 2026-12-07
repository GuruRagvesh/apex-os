// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('react-dom', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react-dom')));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../attendance-refresh', () => ({ refreshAttendanceViews: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../review-queue-api', () => ({
  ...jest.requireActual('../review-queue-api'),
  getUnifiedReviewQueue: jest.fn(),
  decideUnifiedRequest: jest.fn(),
  getForwardCandidates: jest.fn().mockResolvedValue({ items: [] }),
}));

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { UnifiedReviewQueue } from '../UnifiedReviewQueue';
import { decideUnifiedRequest, getUnifiedReviewQueue, type UnifiedReviewItem } from '../review-queue-api';

// Synthetic: an invented person and id, nothing from a real system.
const item: UnifiedReviewItem = {
  id: 'rg-test-1',
  applicationId: 'COR-TEST-1',
  requestType: 'ATTENDANCE_CORRECTION',
  requestTypeLabel: 'Attendance correction',
  subjectUserId: 'u-test-1',
  employee: { id: 'u-test-1', employeeId: 'TE-990', name: 'Nadia Example', avatar: null, photoUrl: null, designation: null, role: null, department: null },
  reason: 'Forgot to punch out',
  requestDate: '2026-11-22T05:00:00.000Z',
  status: 'PENDING',
  sourceStatus: 'PENDING',
  details: { businessDate: '2026-11-21', requestType: 'MISSING_PUNCH' },
  assignedReviewer: null,
  origin: 'USER',
  generatedBy: null,
  requester: { id: 'u-test-1', employeeId: 'TE-990', name: 'Nadia Example', department: null },
  affectedEmployee: null,
  requiresApproval: true,
  reviewActions: ['APPROVE', 'REJECT'],
};

const notOfficial = () =>
  Object.assign(new Error('Attendance setup for this employee on 2026-11-21 is incomplete.'), { status: 409, code: 'ATTENDANCE_NOT_OFFICIAL' });

function renderQueue() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <UnifiedReviewQueue scope="company" />
    </QueryClientProvider>,
  );
}

describe('Attendance Console: approving a correction whose day cannot be made official', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getUnifiedReviewQueue as jest.Mock).mockResolvedValue({ scope: 'company', origin: 'default', total: 1, items: [item] });
    (decideUnifiedRequest as jest.Mock).mockRejectedValue(notOfficial());
  });

  it('says why in the dialog, in plain words, and keeps the request pending', async () => {
    renderQueue();
    fireEvent.click((await screen.findAllByText('Forgot to punch out'))[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        "This day can't be decided yet: Nadia Example's attendance setup is incomplete for 21 Nov 2026, or they weren't employed or are exempt. Fix the setup, then decide again.",
      ),
    );
    // Not a generic toast, not a success, and the dialog stays open on a pending request.
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('any other failure still goes to the usual error toast', async () => {
    (decideUnifiedRequest as jest.Mock).mockRejectedValue(Object.assign(new Error('Another decision was saved first.'), { status: 409, code: 'CORRECTION_ALREADY_DECIDED' }));
    renderQueue();
    fireEvent.click((await screen.findAllByText('Forgot to punch out'))[0]);
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Another decision was saved first.'));
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });
});
