// The repository has two React copies (root: 18, frontend: 19); Testing Library uses the root one, so the code under test does too.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));

let mockPending: any[] = [];
const mockOpenDetails = jest.fn();
jest.mock('../quick-meeting-store', () => ({
  usePendingQuickMeetings: () => mockPending,
  openQuickMeetingDetails: () => mockOpenDetails(),
}));
jest.mock('../MeetingStartModal', () => ({ MeetingStartModal: () => <div>planned meeting form</div> }));
jest.mock('../../ui/ModalPortal', () => ({ ModalPortal: ({ children }: any) => children }));
jest.mock('@/lib/api', () => ({ workdayApi: { getPlannedMeetingsV2: async () => [], startQuickMeeting: jest.fn() } }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));

import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MeetingChooser } from '../MeetingChooser';

/** Meeting button menu (owner, 10 Dec 2026): past meeting details first, when any are waiting. */
function renderChooser(props: { canStartNew?: boolean } = {}) {
  const onClose = jest.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MeetingChooser onClose={onClose} onStarted={jest.fn()} {...props} /></QueryClientProvider>);
  return { onClose };
}

beforeEach(() => { mockPending = []; mockOpenDetails.mockReset(); });

it('goes straight to Quick or Planned when no quick meeting is waiting', () => {
  renderChooser();
  expect(screen.getByText('Quick meeting')).toBeTruthy();
  expect(screen.getByText('Planned meeting')).toBeTruthy();
  expect(screen.queryByText('Past meeting details')).toBeNull();
});

it('asks past details or a new meeting first, with the count', () => {
  mockPending = [{ id: 'q1' }];
  const { onClose } = renderChooser();
  expect(screen.getByText('Past meeting details')).toBeTruthy();
  expect(screen.getByText('1 quick meeting needs details')).toBeTruthy();
  expect(screen.queryByText('Quick meeting')).toBeNull();
  fireEvent.click(screen.getByText('Past meeting details'));
  expect(onClose).toHaveBeenCalled();
  expect(mockOpenDetails).toHaveBeenCalled();
});

it('New meeting then offers Quick or Planned', () => {
  mockPending = [{ id: 'q1' }, { id: 'q2' }];
  renderChooser();
  fireEvent.click(screen.getByText('New meeting'));
  expect(screen.getByText('Quick meeting')).toBeTruthy();
  expect(screen.getByText('Planned meeting')).toBeTruthy();
});

it('hides New meeting when a meeting cannot be started now (e.g. on a break)', () => {
  mockPending = [{ id: 'q1' }];
  renderChooser({ canStartNew: false });
  expect(screen.getByText('Past meeting details')).toBeTruthy();
  expect(screen.queryByText('New meeting')).toBeNull();
});
