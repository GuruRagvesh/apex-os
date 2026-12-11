'use client';

import { NoteTicketList, useNoteRelink } from './NoteTickets';
import { useEffect, useRef, useState } from 'react';
import { NotebookPen } from 'lucide-react';
import styles from './WorkPauseOverlay.module.css';

type Props = {
  /** The notes saved on the server (shared by everyone in the meeting). */
  notes: string | null | undefined;
  onSave: (text: string) => Promise<unknown>;
  /** Shown or hidden. The panel stays mounted while hidden, so nothing typed is lost (owner, 9 Dec 2026). */
  open: boolean;
  /** One per meeting (or quick-meeting break): where an unsaved copy is kept on this device. */
  draftKey: string;
};

const DRAFT_PREFIX = 'apex-meeting-notes-draft:';

function readDraft(key: string): string | null {
  try { return window.localStorage.getItem(DRAFT_PREFIX + key); } catch { return null; }
}
function writeDraft(key: string, text: string | null) {
  try {
    if (text === null) window.localStorage.removeItem(DRAFT_PREFIX + key);
    else window.localStorage.setItem(DRAFT_PREFIX + key, text);
  } catch { /* private mode: the open panel still keeps the text */ }
}

/**
 * Shared meeting notes (minutes) on the frozen meeting screen (owner, 9 Dec 2026).
 * One note per meeting: anyone in it can write, approvers read it with the request.
 * Saves a moment after typing stops, when the box loses focus and when closed.
 */
export function MeetingNotesButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={styles.backButton} onClick={onToggle} aria-expanded={open} aria-controls="meeting-notes">
      <NotebookPen size={17} aria-hidden="true" />
      Notes
    </button>
  );
}

export function MeetingNotesPanel({ notes, onSave, open, draftKey }: Props) {
  // An unsaved copy from this device wins over the server's (e.g. after a reload mid-typing).
  const [text, setText] = useState(() => (typeof window !== 'undefined' ? readDraft(draftKey) : null) ?? notes ?? '');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const dirty = useRef(typeof window !== 'undefined' && readDraft(draftKey) !== null);
  const timer = useRef<number | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const latest = useRef(text);
  latest.current = text;
  // The text as last saved: an edited line that has a ticket keeps it (owner, 10 Dec 2026).
  const saved = useRef(notes ?? '');
  const relink = useNoteRelink(draftKey);

  // Someone else's edits arrive with the meeting; never overwrite what is being typed.
  useEffect(() => {
    if (!dirty.current) { setText(notes ?? ''); saved.current = notes ?? ''; }
  }, [notes]);

  const save = async () => {
    if (!dirty.current) return;
    if (timer.current) window.clearTimeout(timer.current);
    const sent = latest.current;
    setState('saving');
    try {
      await onSave(sent);
      void relink(saved.current, sent);
      saved.current = sent;
      // Typed more while saving: keep it marked unsaved.
      if (latest.current === sent) {
        dirty.current = false;
        writeDraft(draftKey, null);
      }
      setState('saved');
    } catch {
      setState('error');
    }
  };

  // Closing the panel saves; opening it puts the cursor back in the box.
  useEffect(() => {
    if (open) box.current?.focus();
    else void save();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => {
    if (timer.current) window.clearTimeout(timer.current);
    if (dirty.current) void onSave(latest.current).then(() => writeDraft(draftKey, null)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div id="meeting-notes" className={styles.notesPanel} hidden={!open}>
      {/* Points can become tickets while the meeting is still going (owner, 9 Dec 2026). */}
      <NoteTicketList text={text} source={draftKey} noteTitle="Meeting notes" startEditing boxed placement="side" beforeMake={save} editor={<textarea
        ref={box}
        className={styles.notesText}
        value={text}
        maxLength={5000}
        placeholder="Meeting notes"
        aria-label="Meeting notes"
        onChange={(event) => {
          setText(event.target.value);
          dirty.current = true;
          writeDraft(draftKey, event.target.value);
          setState('idle');
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => { void save(); }, 1200);
        }}
        onBlur={() => { void save(); }}
      />} />
      <span className={styles.notesState} aria-live="polite">
        {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : state === 'error' ? 'Not saved — try again' : ''}
      </span>
    </div>
  );
}
