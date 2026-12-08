'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { CakeSlice, Sparkles, X } from 'lucide-react';
import { celebrationsApi, workdayApi } from '@/lib/api';
import { ModalPortal } from '@/components/ui/ModalPortal';
import { pollWhileHealthy } from '@apex/shared-auth';
import s from './birthday-celebration.module.css';

type BirthdayPerson = {
  id: string;
  name: string;
  photoUrl: string | null;
  department: string | null;
  isViewer: boolean;
  acknowledged: boolean;
};

type TodayBirthdays = { businessDate: string; people: BirthdayPerson[] };

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');
}

export function BirthdayCelebrationCenter() {
  const queryClient = useQueryClient();
  const [closing, setClosing] = useState(false);
  const [sendingWish, setSendingWish] = useState(false);
  const { data: workday } = useQuery({
    queryKey: ['workday-today'],
    queryFn: () => workdayApi.getToday() as Promise<any>,
    refetchInterval: pollWhileHealthy(60_000),
    staleTime: 0,
  });
  const status = (workday as any)?.session?.status;
  const workHasStarted = status === 'WORKING' || status === 'ON_BREAK';
  const birthdays = useQuery({
    queryKey: ['birthday-celebrations-today'],
    queryFn: () => celebrationsApi.getBirthdaysToday() as Promise<TodayBirthdays>,
    enabled: workHasStarted,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const people = useMemo(() => birthdays.data?.people.filter((person) => !person.acknowledged) ?? [], [birthdays.data]);
  const person = people.find((entry) => entry.isViewer) ?? people[0] ?? null;
  const open = workHasStarted && people.length > 0 && !closing;

  const close = async () => {
    if (!person || closing) return;
    setClosing(true);
    try {
      await celebrationsApi.acknowledgeBirthdays([person.id]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['birthday-celebrations-today'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications-count'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
    } finally {
      setClosing(false);
    }
  };

  const sendWish = async () => {
    if (!person || person.isViewer || sendingWish) return;
    setSendingWish(true);
    try {
      await celebrationsApi.sendBirthdayWish(person.id);
      toast.success(`Birthday wish sent to ${person.name}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['birthday-celebrations-today'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications-count'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
    } catch (error: any) {
      toast.error(error?.message || 'The birthday wish could not be sent.');
    } finally {
      setSendingWish(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') void close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, person?.id]);

  if (!open || !person) return null;

  const portrait = <span className={s.avatar}>{person.photoUrl ? <img src={person.photoUrl} alt="" /> : initials(person.name)}</span>;
  const decorations = <div className={s.celebrationArt} aria-hidden="true">
    <Sparkles className={s.sparkles} size={25} strokeWidth={1.5} />
    <span className={s.ribbon} />
    <CakeSlice className={s.cakeLine} size={36} strokeWidth={1.45} />
  </div>;

  return (
    <ModalPortal>
      <div className={s.backdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) void close(); }}>
        {person.isViewer ? (
          <section className={`${s.dialog} ${s.selfCard}`} role="dialog" aria-modal="true" aria-labelledby="birthday-heading">
            <button className={s.close} type="button" onClick={() => void close()} aria-label="Close birthday card"><X size={19} /></button>
            <div className={s.selfVisual}>
              <span className={s.brand}>APEX OS</span>
              {decorations}
              {portrait}
            </div>
            <div className={s.selfMessage}>
              <p className={s.eyebrow}>A birthday note from Apex</p>
              <h2 id="birthday-heading">Happy Birthday</h2>
              <p className={s.recipient}>{person.name}</p>
              <span className={s.rule} />
              <p className={s.note}>Wishing you a day filled with good moments and a brilliant year ahead.</p>
              <div className={s.signature}><span>With warm wishes,</span><strong>The Apex team</strong></div>
            </div>
          </section>
        ) : (
          <section className={`${s.dialog} ${s.reminderCard}`} role="dialog" aria-modal="true" aria-labelledby="birthday-heading">
            <button className={s.close} type="button" onClick={() => void close()} aria-label="Close birthday reminder"><X size={19} /></button>
            <div className={s.reminderVisual}>
              <span className={s.brand}>APEX OS</span>
              {decorations}
              {portrait}
            </div>
            <div className={s.reminderBody}>
              <p className={s.eyebrow}>A quick reminder</p>
              <h2 id="birthday-heading">{person.name}’s birthday is today</h2>
              {person.department && <p className={s.department}>{person.department}</p>}
              <p className={s.note}>Make their day a little brighter. Send a quick birthday wish.</p>
              <button className={s.primary} type="button" onClick={() => void sendWish()} disabled={sendingWish}>{sendingWish ? 'Sending…' : 'Send birthday wish'}</button>
              <button className={s.secondary} type="button" onClick={() => void close()} disabled={closing}>Not now</button>
            </div>
          </section>
        )}
      </div>
    </ModalPortal>
  );
}
