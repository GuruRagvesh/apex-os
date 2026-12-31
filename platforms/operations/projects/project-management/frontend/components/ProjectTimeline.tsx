'use client';

import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import { cn, formatDate } from '@apex/shared-utilities';
import { projectsApi } from '../api';
import type { TimelineItem } from '../api/projects-api';
import { describeEvent } from '../lib/project-events';
import { BTN_OUTLINE, BTN_SM, Box, BoxHead, LABEL_CAPS } from '../screens/project-ui';
import { Empty, TabState } from './tab-state';

const timeOf = (at: string) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function Entry({ item }: { item: TimelineItem }) {
  const ev = item.event;
  return (
    <li className="flex gap-3 text-[14px] leading-5">
      <time dateTime={item.at} className="w-[4.5rem] flex-none text-[12px] tabular-nums leading-5 text-[var(--text-secondary)]">{timeOf(item.at)}</time>
      <span className="min-w-0 whitespace-pre-line text-[var(--text-secondary)] [overflow-wrap:anywhere]">
        {item.kind === 'SALES' && <strong className="font-semibold text-[var(--accent)]">Sales </strong>}
        {(item.actor || item.kind === 'EVENT') && <strong className="font-semibold text-[var(--text-primary)]">{item.actor ?? 'Someone'} </strong>}
        {ev ? describeEvent(ev) : item.text}
        {ev?.entityType === 'Ticket' && ev.metadata?.ticketId && <> <Link href={`/tickets/${ev.entityId}`} className="font-semibold text-[var(--accent)] hover:underline">{ev.metadata.ticketId}</Link></>}
      </span>
    </li>
  );
}

export function ProjectTimeline({ projectId }: { projectId: string }) {
  const query = useInfiniteQuery({
    queryKey: ['project-timeline', projectId],
    queryFn: ({ pageParam }) => projectsApi.timeline(projectId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next ?? undefined,
  });
  const days = new Map<string, TimelineItem[]>();
  for (const item of query.data?.pages.flatMap((p) => p.items) ?? []) {
    const day = formatDate(item.at);
    days.set(day, [...(days.get(day) ?? []), item]);
  }
  return (
    <Box>
      <BoxHead title="Timeline" />
      <TabState query={query} what="timeline">{() => (days.size === 0 ? <Empty>Nothing has happened yet</Empty> : (
        <div className="mt-3 space-y-5">
          {[...days].map(([day, items]) => (
            <section key={day} aria-label={day}>
              <h3 className={cn(LABEL_CAPS, 'm-0 mb-2')}>{day}</h3>
              <ul className="m-0 list-none space-y-2 p-0">{items.map((item) => <Entry key={item.id} item={item} />)}</ul>
            </section>
          ))}
          {query.hasNextPage && (
            <button type="button" className={cn(BTN_OUTLINE, BTN_SM)} disabled={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
              {query.isFetchingNextPage ? 'Loading…' : 'Show older'}
            </button>
          )}
        </div>
      ))}</TabState>
    </Box>
  );
}
