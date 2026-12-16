'use client';

import { useEffect, useRef, useState } from 'react';
import { animate, splitText, stagger } from 'animejs';
import { ArrowLeft, Coffee, Phone, Play } from 'lucide-react';
import { ModalPortal } from '@/components/ui/ModalPortal';
import styles from './WorkPauseOverlay.module.css';
import { MeetingNotesButton, MeetingNotesPanel } from './MeetingNotesPanel';

type WorkPauseOverlayProps = {
  /** 'call' (owner, 8 Dec 2026) is a break that only records its time; it reads CALL with a phone icon. */
  kind: 'break' | 'meeting' | 'call';
  elapsedMinutes: number;
  plannedMinutes?: number | null;
  resuming: boolean;
  onResume: () => void;
  /** Meeting only: hide this layer while the meeting keeps running. */
  onBackToApex?: () => void;
  /** Meeting only (organizer): the meeting never happened, record nothing. */
  onCancelMeeting?: () => void;
  meetingAgenda?: string | null;
  meetingPeople?: { name: string; status: string }[];
  /** Meeting only: the shared notes and how to save them. */
  meetingNotes?: string | null;
  onSaveNotes?: (text: string) => Promise<unknown>;
  /** The meeting (or quick-meeting break) the notes belong to. */
  notesKey?: string;
};

function elapsedLabel(minutes: number) {
  if (minutes < 1) return 'Just started';
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours ? `${hours}h ${remainder}m elapsed` : `${remainder} min elapsed`;
}

export function WorkPauseOverlay({ kind, elapsedMinutes, plannedMinutes, resuming, onResume, onBackToApex, onCancelMeeting, meetingAgenda, meetingPeople, meetingNotes, onSaveNotes, notesKey }: WorkPauseOverlayProps) {
  const [notesOpen, setNotesOpen] = useState(false);
  const layerRef = useRef<HTMLElement | null>(null);
  const wordRef = useRef<HTMLHeadingElement | null>(null);
  const isMeeting = kind === 'meeting';
  const [resumeConfirmationPending, setResumeConfirmationPending] = useState(false);

  useEffect(() => {
    setResumeConfirmationPending(false);
  }, [kind]);

  useEffect(() => {
    const target = wordRef.current;
    if (!target) return;

    const split = splitText(target, {
      words: false,
      chars: { class: 'split-char' },
    });

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return () => split.revert();
    }

    const animation = animate(split.chars, {
      y: [
        { to: '-2.75rem', ease: 'outExpo', duration: 600 },
        { to: 0, ease: 'outBounce', duration: 800, delay: 100 },
      ],
      rotate: {
        from: '-1turn',
        delay: 0,
      },
      delay: stagger(50),
      ease: 'inOutCirc',
      loopDelay: 1000,
      loop: true,
    });

    return () => {
      animation.cancel();
      split.revert();
    };
  }, [kind]);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;

    // Keep only the server-timed break warning interactive above this frozen
    // scene. Every other application surface remains inert while paused.
    const siblings = Array.from(document.body.children).filter((element) =>
      element !== layer && !element.hasAttribute('data-break-warning-layer'),
    ) as HTMLElement[];
    const previous = siblings.map((element) => ({ element, inert: element.inert }));
    siblings.forEach((element) => { element.inert = true; });
    return () => previous.forEach(({ element, inert }) => { element.inert = inert; });
  }, []);

  return (
    <ModalPortal>
      <section
        ref={layerRef}
        className={styles.layer}
        data-kind={kind}
        data-note-side-host=""
        role="dialog"
        aria-modal="true"
        aria-labelledby="work-pause-title"
        aria-describedby="work-pause-status"
      >
        <div className={styles.content}>
          {/* No icon above the word for meetings (owner, 2026-11-26); the break keeps its cup. */}
          {!isMeeting && <span className={styles.icon} aria-hidden="true">{kind === 'call' ? <Phone size={25} /> : <Coffee size={25} />}</span>}
          <h2 key={kind} ref={wordRef} id="work-pause-title" className={`${styles.word} ${isMeeting ? styles.meetingWord : ''}`}>
            {isMeeting ? 'MEETING' : kind === 'call' ? 'CALL' : 'BREAK'}
          </h2>
          <p id="work-pause-status" className={styles.status}>
            {isMeeting ? 'Meeting in progress' : kind === 'call' ? 'Call in progress' : 'Workday paused'}
          </p>
          <p className={styles.timer}>
            {elapsedLabel(elapsedMinutes)}
            {!isMeeting && plannedMinutes ? ` · ${plannedMinutes} min planned` : ''}
          </p>
          {isMeeting && meetingAgenda && <p className={styles.agenda}>{meetingAgenda}</p>}
          {isMeeting && meetingPeople && meetingPeople.length > 0 && (
            <ul className={styles.people} aria-label="Attendees">
              {meetingPeople.map((person) => (
                <li key={person.name} data-status={person.status}>{person.name}{person.status === 'INVITED' ? ' · invited' : person.status === 'REJECTED' ? ' · declined' : person.status === 'LEFT' ? ' · left' : ''}</li>
              ))}
            </ul>
          )}
          {isMeeting && (
            <div className={styles.meetingActions}>
              {onBackToApex && (
                <button type="button" className={styles.backButton} onClick={onBackToApex}>
                  <ArrowLeft size={17} aria-hidden="true" />
                  Back to Apex
                </button>
              )}
              {onSaveNotes && <MeetingNotesButton open={notesOpen} onToggle={() => setNotesOpen((v) => !v)} />}
              <button type="button" className={styles.meetingResume} onClick={onResume} disabled={resuming}>
                <Play size={17} fill="currentColor" aria-hidden="true" />
                {resuming ? 'Resuming…' : 'Resume Work'}
              </button>
            </div>
          )}
          {isMeeting && onSaveNotes && notesKey && <MeetingNotesPanel key={notesKey} open={notesOpen} draftKey={notesKey} notes={meetingNotes} onSave={onSaveNotes} />}
          {isMeeting && onCancelMeeting && (
            <button type="button" className={styles.cancelMeeting} onClick={onCancelMeeting} disabled={resuming}>
              Cancel meeting (it didn't happen)
            </button>
          )}
        </div>

        {!isMeeting && (
          <button
            type="button"
            className={styles.resume}
            onClick={() => {
              if (resumeConfirmationPending) onResume();
              else setResumeConfirmationPending(true);
            }}
            disabled={resuming}
            aria-label={resumeConfirmationPending ? 'Confirm resume work and end break' : 'Resume work'}
          >
            <Play size={17} fill="currentColor" aria-hidden="true" />
            {resuming ? 'Resuming…' : resumeConfirmationPending ? 'Click again to resume' : 'Resume Work'}
          </button>
        )}
      </section>
    </ModalPortal>
  );
}
