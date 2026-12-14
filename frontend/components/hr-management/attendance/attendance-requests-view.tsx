'use client';

// Attendance requests (leave and corrections, Transfer to…, Other approvals) with
// their own reads and decisions. Shown on HR approvals for HR and admins, and on
// the Attendance page for managers (their team), owner 14 Dec 2026. Moved here
// unchanged from the Attendance page.
import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import p from '../people/people.module.css';
import { attendanceApi, attendanceKeys, type AttendanceFilters, type RequestFilters } from './attendance-api';
import type { UnifiedReviewItem } from '../../attendance/review-queue-api';
import type { RequestRow, RequestsData } from './attendance-types';
import { AttendanceRequests, type Decide } from './attendance-requests';
import { OtherApprovals } from './attendance-other-approvals';
import type { TransferApi } from './attendance-transfer';
import { cx } from './attendance-ui';
import { httpStatus } from '../http-error';

export const NO_ATTENDANCE_FILTERS: AttendanceFilters = { from: '', to: '', departmentId: '', type: '', search: '' };

export function AttendanceRequestsView({
  filters = NO_ATTENDANCE_FILTERS,
  alertDays,
  corrections = false,
  fixture,
}: {
  filters?: AttendanceFilters;
  /** Red after this many days waiting; read from the Attendance numbers when not given. */
  alertDays?: number;
  /** Open on waiting corrections (the daily register's shortcut). */
  corrections?: boolean;
  /** Dev design fixture: show this data, decide nothing. */
  fixture?: RequestsData;
}) {
  const client = useQueryClient();
  const [rq, setRq] = useState<RequestFilters>({ state: 'p', kind: corrections ? 'cor' : 'all', within: 'all', people: 'all' });
  const base = { retry: false, staleTime: 60_000, placeholderData: keepPreviousData, meta: { persist: false } } as const;
  const rqServer: RequestFilters = rq.kind === 'other' ? { ...rq, kind: 'all' } : rq;
  const requests = useQuery({ ...base, queryKey: attendanceKeys.requests(filters, rqServer), queryFn: () => attendanceApi.requests(filters, rqServer), enabled: !fixture });
  const others = useQuery({ ...base, queryKey: [...attendanceKeys.all, 'other-approvals'], queryFn: attendanceApi.otherApprovals, enabled: !fixture && rq.kind === 'other' });
  const numbers = useQuery({ ...base, queryKey: attendanceKeys.analytics(filters), queryFn: () => attendanceApi.analytics(filters), enabled: !fixture && alertDays === undefined });

  const refresh = () => client.invalidateQueries({ queryKey: attendanceKeys.all });
  const decide: Decide = async (row: RequestRow, action, reason, grantedStatus) => {
    if (fixture) return;
    const decision = action === 'ok' ? 'APPROVE' : 'REJECT';
    if (row.kind === 'cor') await attendanceApi.decideCorrection(row.id, decision, reason, grantedStatus);
    else await attendanceApi.decideLeave(row.id, decision);
    await refresh();
  };
  const transfer: TransferApi = {
    candidates: (type, id) => (fixture ? Promise.resolve({ items: [] }) : attendanceApi.forwardCandidates(type, id)),
    forward: async (item, reviewerId, reason) => {
      if (fixture) return null;
      const out = await attendanceApi.forward(item, reviewerId, reason);
      await refresh();
      return out;
    },
  };
  const otherApi = {
    decide: async (item: UnifiedReviewItem, decision: 'APPROVE' | 'REJECT', reason: string) => {
      const out = await attendanceApi.decideOther(item, decision, reason);
      await refresh();
      return out;
    },
    review: async (item: UnifiedReviewItem, action: 'MARK_REVIEWED' | 'DISMISS', reason: string) => {
      const out = await attendanceApi.reviewAlert(item, action, reason);
      await refresh();
      return out;
    },
  };

  const data = fixture ?? requests.data;
  if (!data) {
    const status = requests.isError ? httpStatus(requests.error) : 0;
    const text = !requests.isError ? 'Loading requests…' : status === 403 ? 'You do not have access to requests.' : status === 404 ? 'Attendance is not switched on.' : 'Could not load requests. Try again later.';
    return <section className={cx('card', 'mt')}><p className={p.sub}>{text}</p></section>;
  }
  return (
    <AttendanceRequests
      data={data}
      q={rq}
      setQ={setRq}
      decide={decide}
      transfer={transfer}
      other={<OtherApprovals items={others.data} loading={others.isLoading} error={others.error} api={otherApi} transfer={transfer} />}
      alertDays={alertDays ?? numbers.data?.assumptions.waitingAlertDays ?? 3}
    />
  );
}
