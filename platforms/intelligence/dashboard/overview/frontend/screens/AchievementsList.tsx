'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, Loader2, Medal, Trophy } from 'lucide-react';
import { dashboardApi } from '../api/dashboard-api';
import type { PersonalHighlightPayload } from './home-types';

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

const tones: Record<string, string> = {
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  blue: 'border-blue-200 bg-blue-50 text-blue-800',
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  violet: 'border-violet-200 bg-violet-50 text-violet-800',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  cyan: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  rose: 'border-rose-200 bg-rose-50 text-rose-800',
};

function BadgeIcon({ kind }: { kind: string }) {
  return kind === 'LEADER' ? <Trophy size={18} /> : kind === 'PERSONAL_BEST' ? <Medal size={18} /> : <CalendarCheck size={18} />;
}

/** This month's achievements, shown in the Achievements tab of the notifications pop-up. */
export function AchievementsList() {
  const month = currentMonth();
  const query = useQuery({
    queryKey: ['home-personal-highlights', month],
    queryFn: () => dashboardApi.getPersonalHighlights(month) as Promise<PersonalHighlightPayload>,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  });
  const achievements = query.data?.achievements ?? [];

  if (query.isLoading) return <div className="grid min-h-28 place-items-center"><Loader2 size={18} className="animate-spin text-[var(--text-tertiary)]" /></div>;
  if (query.isError) return <p className="px-4 py-8 text-center text-[14px] text-[var(--text-secondary)]">Achievements could not be loaded.</p>;
  if (!achievements.length) return <div className="px-4 py-8 text-center"><Trophy size={20} className="mx-auto text-[var(--text-tertiary)]" /><p className="mt-2 text-[14px] text-[var(--text-secondary)]">No achievements yet</p></div>;
  return <div className="space-y-2 p-3">{achievements.map((badge) => <article key={badge.id} className={`flex items-center gap-3 rounded-[12px] border p-3 ${tones[badge.tone] ?? tones.blue}`}><span className="grid h-8 w-8 shrink-0 place-items-center"><BadgeIcon kind={badge.kind} /></span><div><p className="text-[14px] font-bold">{badge.title}</p><p className="mt-0.5 text-[12px] leading-4 opacity-80">{badge.detail}</p></div></article>)}</div>;
}
