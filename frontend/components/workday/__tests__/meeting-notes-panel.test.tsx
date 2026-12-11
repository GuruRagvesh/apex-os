// The repository has two React copies (root: 18, frontend: 19); Testing Library uses the root one, so the code under test does too.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
// The ticket list around the box is tested in note-tickets.test.tsx; here only the box matters.
jest.mock('../NoteTickets', () => ({ NoteTicketList: ({ editor }: any) => editor, useNoteRelink: () => () => Promise.resolve() }));
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MeetingNotesButton, MeetingNotesPanel } from '../MeetingNotesPanel';

/**
 * Meeting notes survive closing the Notes box (owner, 9 Dec 2026): a stray
 * click on Notes must never clear what was written, or let an empty box save
 * over it.
 */
function Screen({ onSave, notes = '' }: { onSave: (text: string) => Promise<unknown>; notes?: string }) {
  const [open, setOpen] = useState(true);
  return <>
    <MeetingNotesButton open={open} onToggle={() => setOpen((v) => !v)} />
    <MeetingNotesPanel open={open} draftKey="meeting:m1" notes={notes} onSave={onSave} />
  </>;
}

beforeEach(() => { window.localStorage.clear(); jest.useFakeTimers(); });
afterEach(() => jest.useRealTimers());

it('keeps the text when Notes is closed and opened again, and saves on close', async () => {
  const onSave = jest.fn(async () => ({}));
  render(<Screen onSave={onSave} />);
  fireEvent.change(screen.getByLabelText('Meeting notes'), { target: { value: 'Agreed the login fix' } });

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Notes' })); });
  expect(onSave).toHaveBeenCalledWith('Agreed the login fix');

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Notes' })); });
  expect(screen.getByLabelText('Meeting notes')).toHaveValue('Agreed the login fix');
});

it('does not wipe the text when the screen still has the older saved notes', async () => {
  const onSave = jest.fn(async () => ({}));
  const { rerender } = render(<Screen onSave={onSave} notes="" />);
  fireEvent.change(screen.getByLabelText('Meeting notes'), { target: { value: 'Point one' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Notes' })); });
  rerender(<Screen onSave={onSave} notes="" />);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Notes' })); });
  expect(screen.getByLabelText('Meeting notes')).toHaveValue('Point one');
});

it('brings back unsaved text after the page reloads', () => {
  const failing = jest.fn(async () => { throw new Error('offline'); });
  const first = render(<Screen onSave={failing} />);
  fireEvent.change(screen.getByLabelText('Meeting notes'), { target: { value: 'Not sent yet' } });
  first.unmount();
  render(<Screen onSave={jest.fn(async () => ({}))} notes="" />);
  expect(screen.getByLabelText('Meeting notes')).toHaveValue('Not sent yet');
});
