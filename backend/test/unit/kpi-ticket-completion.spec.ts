import { readFileSync } from 'fs';
import { resolve } from 'path';
import { TicketStatus } from '@prisma/client';
import {
  CANCELLED_TICKET_STATUSES,
  COMPLETED_TICKET_STATUSES,
  RESOLVED_TICKET_STATUSES,
} from '../../src/common/constants/ticket-outcomes';
import { projectTicketStats } from '../../src/modules/operations/projects/projects.service';

// P1-1. Completed = DONE; CLOSED = cancelled (docs/product/KPI_CONTRACT_TICKET_OUTCOMES.md).
// Every completion KPI counted CLOSED as completed, inflating throughput,
// on-time delivery, recognition and project progress with cancelled work.

describe('ticket outcome contract', () => {
  it('defines completed, cancelled and resolved without overlap between the first two', () => {
    expect(COMPLETED_TICKET_STATUSES).toEqual([TicketStatus.DONE]);
    expect(CANCELLED_TICKET_STATUSES).toEqual([TicketStatus.CLOSED]);
    expect(RESOLVED_TICKET_STATUSES).toEqual([TicketStatus.DONE, TicketStatus.CLOSED]);
  });
});

describe('project progress', () => {
  const t = (...statuses: string[]) => statuses.map((status) => ({ status }));

  it('counts DONE as completed and leaves CLOSED (cancelled) out of scope', () => {
    // 8 done, 2 cancelled: all in-scope work is finished.
    expect(projectTicketStats(t(...Array(8).fill('DONE'), 'CLOSED', 'CLOSED'))).toEqual({
      total: 10, done: 8, cancelled: 2, open: 0, progress: 100,
    });
  });

  it('a cancelled ticket is never counted as done', () => {
    expect(projectTicketStats(t('DONE', 'CLOSED', 'OPEN', 'REVIEW'))).toEqual({
      total: 4, done: 1, cancelled: 1, open: 2, progress: 33,
    });
  });

  it('shows 0% for no tickets, or only cancelled ones', () => {
    expect(projectTicketStats([]).progress).toBe(0);
    expect(projectTicketStats(t('CLOSED', 'CLOSED')).progress).toBe(0);
  });
});

describe('no completion KPI counts CLOSED as completed', () => {
  // A source guard: "DONE or CLOSED" as a completion filter is what the contract
  // replaced. Terminal "notIn" filters (not active any more) are unaffected.
  const files = [
    'src/modules/platform/analytics/analytics.service.ts',
    'src/modules/platform/dashboard/home-insights.service.ts',
    'src/modules/platform/dashboard/home-carousel.service.ts',
    'src/modules/platform/dashboard/home-experience.service.ts',
    'src/modules/platform/dashboard/team-insights.service.ts',
    'src/modules/operations/projects/projects.service.ts',
  ];
  const completionAsDoneOrClosed = [
    /in:\s*\[\s*'DONE',\s*'CLOSED'\s*\]/,
    /in:\s*\[\s*TicketStatus\.DONE,\s*TicketStatus\.CLOSED\s*\]/,
    /=\s*\[\s*'DONE',\s*'CLOSED'\s*\]/,
    /=\s*\[\s*TicketStatus\.DONE,\s*TicketStatus\.CLOSED\s*\]/,
    /status === 'DONE' \|\| t\.status === 'CLOSED'/,
  ];

  it.each(files)('%s', (file) => {
    const source = readFileSync(resolve(__dirname, '../..', file), 'utf8');
    for (const pattern of completionAsDoneOrClosed) expect(source).not.toMatch(pattern);
  });
});
