'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CalendarRange, ListChecks, Plus } from 'lucide-react';
import { useAuthStore } from '@apex/core-identity';
import { dayAmount } from '@apex/shared-utilities';
import { LeaveRecordDialog } from '../hr-management/attendance/leave-record';
import { countedOnLabel, getMyCompOffCredits, getMyLeaveBalance } from '../attendance/leave-balance-api';
import s from './my-attendance.module.css';

/**
 * Leave (board 1): Annual leave and Comp off available now, with "Total leaves" (the Leave page)
 * and "Apply leave" (the Leave page with the Apply pop-up open). A balance that cannot be read
 * shows "—" and "Unavailable", never 0.
 */
export function LeaveBox() {
  const { user } = useAuthStore();
  const [record, setRecord] = useState(false);
  const annual = useQuery({
    queryKey: ['my-leave-balance', 'ANNUAL'],
    queryFn: () => getMyLeaveBalance('ANNUAL'),
    staleTime: 300_000,
    retry: false,
  });
  const compOff = useQuery({
    queryKey: ['my-comp-off'],
    queryFn: getMyCompOffCredits,
    staleTime: 300_000,
    retry: false,
  });
  const known = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
  const balance = annual.data;
  const countedOn = countedOnLabel(balance);
  const annualCaption = balance && known(balance.allocation)
    ? [countedOn ? `${dayAmount(balance.allocation)} on ${countedOn}` : `of ${dayAmount(balance.allocation)}`, known(balance.approved) ? `${dayAmount(balance.approved)} used${countedOn ? ' since' : ''}` : null, known(balance.pending) ? `${dayAmount(balance.pending)} pending` : null]
      .filter(Boolean).join(' · ')
    : undefined;

  return (
    <section className={`${s.box} ${s.leaveBox}`} aria-labelledby="leave-box-title">
      <div className={s.boxHead}>
        <h2 id="leave-box-title" className={s.boxTitle}>Leave</h2>
        <span className={s.boxSub}>Available now</span>
      </div>
      <div className={s.leaveTiles} aria-label="Leave balances">
        <LeaveTile
          label="Annual leave"
          value={balance?.balance}
          loading={annual.isPending}
          unavailable={annual.isError}
          caption={annualCaption}
        />
        <LeaveTile
          label="Comp off"
          value={compOff.data?.length}
          loading={compOff.isPending}
          unavailable={compOff.isError}
        />
      </div>
      <div className={s.boxActions}>
        <Link href="/leave" className={s.outlineButton}><CalendarRange aria-hidden="true" />Total leaves</Link>
        <Link href="/leave?apply=true" className={s.filledButton}><Plus aria-hidden="true" />Apply leave</Link>
        {balance?.source === 'RULES' && user && <button type="button" className={s.outlineButton} onClick={() => setRecord(true)}><ListChecks aria-hidden="true" />Every cut</button>}
      </div>
      {record && user && <LeaveRecordDialog userId={user.id} name={user.name ?? 'You'} onClose={() => setRecord(false)} />}
    </section>
  );
}

function LeaveTile({ label, value, loading, unavailable, caption }: {
  label: string;
  value?: number | null;
  loading: boolean;
  unavailable: boolean;
  caption?: string;
}) {
  const known = typeof value === 'number' && Number.isFinite(value);
  const shown = !loading && !unavailable && known;
  return (
    <div className={s.leaveTile} data-unavailable={unavailable || undefined}>
      <small>{label}</small>
      <span className={s.leaveValue}><strong>{shown ? dayAmount(value) : '—'}</strong>{shown && <span>days</span>}</span>
      <span className={s.leaveCaption}>
        {unavailable ? 'Unavailable' : loading ? 'Loading' : !known ? 'Not recorded' : caption ?? ''}
      </span>
    </div>
  );
}
