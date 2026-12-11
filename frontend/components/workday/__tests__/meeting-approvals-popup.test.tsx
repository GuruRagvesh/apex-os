// The repository has two React copies (root: 18, frontend: 19); Testing Library uses the root one, so the code under test does too.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { fireEvent, render, screen } from '@testing-library/react';
import { MeetingApprovalsPopup } from '../MeetingApprovalCard';

/** Every waiting meeting in one pop-up; tick and decide together (owner, 9 Dec 2026, option C). */
const meeting = (id: string, agenda: string, notes: string | null = null) => ({
  id, agenda, kind: 'QUICK', type: 'INTERNAL', notes, ticketId: null,
  organizer: { id: 'o1', name: 'Shama' }, attendees: [{ userId: 'p1', name: 'Dhruv Patel' }],
  startedAt: '2026-12-08T10:01:00.000Z', endedAt: '2026-12-08T10:41:00.000Z',
});

it('lists every meeting, all ticked, and approves the ticked ones together', () => {
  const onDecide = jest.fn();
  render(<MeetingApprovalsPopup meetings={[meeting('m1', 'Sprint check-in'), meeting('m2', 'Client call')]} busy={false} onDecide={onDecide} onClose={jest.fn()} />);
  expect(screen.getByText('Sprint check-in')).toBeInTheDocument();
  expect(screen.getByText('Client call')).toBeInTheDocument();
  expect(screen.getByText('2 selected')).toBeInTheDocument();

  fireEvent.click(screen.getByLabelText('Select Client call'));
  fireEvent.click(screen.getByRole('button', { name: 'Approve 1' }));
  expect(onDecide).toHaveBeenCalledWith(['m1'], true);
});

it('rejects the ticked ones and opens notes on click', () => {
  const onDecide = jest.fn();
  render(<MeetingApprovalsPopup meetings={[meeting('m1', 'Sprint check-in', 'Agreed the login fix')]} busy={false} onDecide={onDecide} onClose={jest.fn()} />);
  expect(screen.queryByText('Agreed the login fix')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show notes' }));
  expect(screen.getByText('Agreed the login fix')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reject 1' }));
  expect(onDecide).toHaveBeenCalledWith(['m1'], false);
});

it('a click outside does not close it; × does', () => {
  const onClose = jest.fn();
  const { container } = render(<MeetingApprovalsPopup meetings={[meeting('m1', 'Sync')]} busy={false} onDecide={jest.fn()} onClose={onClose} />);
  const backdrop = document.querySelector('[data-apex-modal-backdrop="true"]') ?? container;
  fireEvent.mouseDown(backdrop);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalled();
});
