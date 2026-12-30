import { Prisma } from '@prisma/client';

const latest = { take: 1, select: { createdAt: true }, orderBy: { createdAt: 'desc' } } as const;

/** What lastActivityAt() reads: add it to a ticket select. */
export const ACTIVITY_SELECT = {
  createdAt: true,
  history: { take: 1, select: { changedAt: true }, orderBy: { changedAt: 'desc' } },
  comments: latest,
  attachments: latest,
  timeLogs: { take: 1, select: { startedAt: true, endedAt: true }, orderBy: { startedAt: 'desc' } },
} satisfies Prisma.TicketSelect;

/** When anyone last did something on the ticket; a running timer counts as now. */
export function lastActivityAt(t: Prisma.TicketGetPayload<{ select: typeof ACTIVITY_SELECT }>, now: Date): Date {
  const log = t.timeLogs[0];
  const times = [t.createdAt, t.history[0]?.changedAt, t.comments[0]?.createdAt, t.attachments[0]?.createdAt, log && (log.endedAt ?? now)];
  return new Date(Math.max(...times.map((d) => d?.getTime() ?? 0)));
}
