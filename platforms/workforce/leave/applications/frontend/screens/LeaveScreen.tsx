'use client';

import { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { leaveApi, compOffApi } from '../api';
import { useAuthStore } from '@apex/core-identity';
import { LEAVE_STATUS_LABELS } from '../lib/leave-status';
import { knownNumber, metricText, presentLeaveError } from '../lib/leave-presentation';
import { CompOffGrantPanel } from '../components/CompOffGrantPanel';
import { cn, dayAmount, formatDate, getInitials } from '@apex/shared-utilities';
import {
  Plus, CheckCircle, XCircle, AlertTriangle, Info, ChevronDown, Check, X, Send, Plane,
} from 'lucide-react';
import { PeoplePopup, Pill, RoleBadge, Select, TicketsHero, peopleBtn, roleWords, type HeroTone, type PillTone } from '@apex/shared-ui';
import toast from 'react-hot-toast';
import { useSearchParams } from 'next/navigation';
import { RemediationDialog, displayLeaveSetupStatus, useRemediation } from '@apex/shared-remediation';
import { createRemediationActionRunner } from '@apex/shared-remediation/api';
import { shouldRetryTransientQuery, transientQueryRetryDelay } from '@apex/shared-auth';

// Refined policy: one annual paid balance. Emergency is a submission mode,
// never a separate entitlement category.
const LEAVE_TYPES = ['ANNUAL', 'COMP_OFF', 'UNPAID'];

/**
 * Types whose entitlement is NOT the generic leave balance shown above the form.
 *
 * Casual and Sick are separate per-financial-year pools, and Comp Off is funded
 * by earned credits with no entitlement in either pool. Blocking
 * these on the generic balance would refuse a request the server would happily
 * accept -- and for Comp Off it would refuse every request, since its
 * entitlement from that pool is always zero. The server validates the real
 * per-type balance either way; this only decides whether the button is
 * pre-emptively disabled.
 */
const SEPARATELY_FUNDED_TYPES = ['ANNUAL', 'COMP_OFF', 'UNPAID'];
const retryLeaveRead = (failureCount: number, error: unknown) =>
  failureCount < 2 && shouldRetryTransientQuery(failureCount, error);

/** Longest rejection reason the server keeps (RejectLeaveRequestDto). */
const REJECTION_REASON_MAX = 500;

/** Hero tiles (board 6): Total, Pending, Approved, Rejected. */
const LEAVE_TONE: Record<string, HeroTone> = {
  ALL: { label: 'Total', text: 'var(--nm-text, #0A1B42)', fill: 'var(--nm-box, #FFFFFF)', border: 'var(--nm-line, #E3E7EE)', dot: 'var(--nm-grey, #0A1B42)', hint: 'Every leave request you can see.' },
  PENDING: { label: 'Pending', text: 'var(--nm-yellow, #977428)', fill: 'var(--nm-yellow-bg, #FFFCEB)', border: 'var(--nm-yellow-line, #F3E6B3)', dot: '#E6C35C', hint: 'Waiting for a decision.' },
  APPROVED: { label: 'Approved', text: 'var(--nm-green, #2E7D4F)', fill: 'rgba(108,192,139,.12)', border: 'rgba(108,192,139,.5)', dot: '#6CC08B', hint: 'Approved requests.' },
  REJECTED: { label: 'Rejected', text: 'var(--nm-red, #B54848)', fill: 'var(--nm-red-bg, #FEF6F6)', border: 'var(--nm-red-line, #F8DCDC)', dot: 'var(--nm-red, #B91C1C)', hint: 'Rejected requests.' },
};

const STATUS_TONE: Record<string, PillTone> = { PENDING: 'yellow', APPROVED: 'green', REJECTED: 'red', CANCELLED: 'grey' };

/** ANNUAL → "Annual", COMP_OFF → "Comp off". */
const typeWords = (type?: string | null) => {
  if (!type) return 'Leave';
  const words = type.toLowerCase().replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** "02 Oct 2026" for one day, "08 Dec 2026 – 10 Dec 2026" for a range. */
const dateRange = (start: string, end: string) => {
  const a = formatDate(start);
  const b = formatDate(end);
  return a === b ? a : `${a} – ${b}`;
};

const labelCls = 'mb-1.5 block text-[12px] font-semibold text-[var(--text-secondary)]';
const sectionCls = 'rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] shadow-[0_1px_2px_rgba(0,11,43,.04),0_8px_24px_rgba(0,11,43,.05)]';
const detailLabel = 'text-[12px] font-bold uppercase tracking-wide text-[var(--text-secondary)]';

export default function LeavePage() {
  const { user } = useAuthStore();
  const qc = useQueryClient();

  const _roleName = (user?.role as any)?.name || (user?.role as any) || '';
  const _isAdmin  = _roleName === 'ADMIN' || _roleName === 'SUPER_ADMIN';
  // HR has Admin access on Leave (owner, 5 Dec): the server already lets HR see every request and act at the HR stage,
  // so HR gets the same three tabs as Admin. Approve / Reject still shows only where the server says viewerCanApprove.
  const isManager = _roleName === 'MANAGER' || _roleName === 'TEAM_LEAD' || _isAdmin || (user as any)?.isHR === true;
  const isSuperAdmin = _roleName === 'SUPER_ADMIN';
  // HR / Admin / Super Admin grant comp off (Super Admin is inside _isAdmin).
  const canGrantCompOff = _isAdmin || isSuperAdmin || (user as any)?.isHR === true;

  // Managers land on "Needs Action" tab first; employees see their own requests
  const [showNew, setShowNew] = useState(false);
  const [showCompOff, setShowCompOff] = useState(false);
  const [tab, setTab] = useState<'all' | 'mine' | 'pending'>(isManager ? 'pending' : 'mine');

  const searchParams = useSearchParams();
  const queryString = searchParams.toString();

  useEffect(() => {
    const params = new URLSearchParams(queryString);
    const qTab = params.get('tab');
    if (qTab === 'needs-action' || qTab === 'pending') {
      setTab('pending');
    } else if (qTab === 'mine') {
      setTab('mine');
    } else if (qTab === 'all') {
      setTab('all');
    }

    // Calendar shortcuts land on the canonical Leave flow.  Keeping the form
    // here gives every request the same validation, balance checks and
    // approval workflow as a leave request started directly from this page.
    if (params.get('apply') === 'true') {
      const startDate = params.get('startDate') ?? '';
      const endDate = params.get('endDate') ?? startDate;
      const type = params.get('type');
      setForm((current) => ({
        ...current,
        startDate,
        endDate: endDate >= startDate ? endDate : startDate,
        type: type && LEAVE_TYPES.includes(type) ? type : current.type,
      }));
      setShowNew(true);
    }
  }, [queryString]);
  const [form, setForm] = useState({ type: 'ANNUAL', startDate: '', endDate: '', reason: '', submissionMode: 'STANDARD' as 'STANDARD' | 'EMERGENCY' });

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [balances, setBalances] = useState<Record<string, any>>({});
  const [loadingBalances, setLoadingBalances] = useState<Record<string, boolean>>({});
  const [balanceErrors, setBalanceErrors] = useState<Record<string, boolean>>({});

  // Comp off is funded by earned credits and nothing else -- there is no
  // fallback into the Casual or Emergency pools -- so the employee has to see
  // how many unexpired credits they hold before requesting one.
  const {
    data: compOffCredits,
    isLoading: loadingCompOff,
    isError: compOffFailed,
    refetch: refetchCompOff,
    isFetching: fetchingCompOff,
  } = useQuery({
    queryKey: ['comp-off-mine', user?.id],
    queryFn: () => compOffApi.mine() as Promise<any[]>,
    enabled: !!user,
    staleTime: 60_000,
    retry: retryLeaveRead,
    retryDelay: transientQueryRetryDelay,
  });
  const availableCompOff = Array.isArray(compOffCredits)
    ? compOffCredits.reduce((sum, credit) => sum + Number(credit.remainingMinutes ?? credit.creditMinutes ?? 540), 0) / 540
    : null;
  // Comp off is offered only once overtime has earned one full day (9 h of
  // credit, e.g. three 12-hour days). While the balance is unknown the server decides.
  const compOffEligible = availableCompOff == null || availableCompOff >= 1;
  const leaveTypeOptions = compOffEligible ? LEAVE_TYPES : LEAVE_TYPES.filter((t) => t !== 'COMP_OFF');
  useEffect(() => {
    if (!compOffEligible) setForm((f) => (f.type === 'COMP_OFF' ? { ...f, type: 'ANNUAL' } : f));
  }, [compOffEligible]);

  // Apply leave form extras
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfDayType, setHalfDayType] = useState<'FIRST_HALF' | 'SECOND_HALF'>('FIRST_HALF');

  // Reject confirmation state (the row is kept so the pop-up can name the person and dates)
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectingLeave, setRejectingLeave] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Cancel-your-own-request confirmation
  const [cancellingLeave, setCancellingLeave] = useState<any | null>(null);

  const loadBalance = async (userId: string) => {
    if (loadingBalances[userId]) return;
    setLoadingBalances(prev => ({ ...prev, [userId]: true }));
    setBalanceErrors(prev => ({ ...prev, [userId]: false }));
    try {
      const bal = await leaveApi.getBalance(userId);
      setBalances(prev => ({ ...prev, [userId]: bal }));
    } catch {
      setBalanceErrors(prev => ({ ...prev, [userId]: true }));
    } finally {
      setLoadingBalances(prev => ({ ...prev, [userId]: false }));
    }
  };

  const toggleExpand = async (id: string, userId: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (!balances[userId] || balanceErrors[userId]) await loadBalance(userId);
  };

  // Form duration fetched from authoritative backend
  const [formDuration, setFormDuration] = useState<number | null>(null);
  const [durationState, setDurationState] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');

  useEffect(() => {
    if (form.startDate && form.endDate) {
      let cancelled = false;
      setDurationState('loading');
      setFormDuration(null);
      leaveApi.getDuration(form.startDate, form.endDate, isHalfDay)
        .then((res: any) => {
          if (cancelled) return;
          const duration = Number(res);
          if (!Number.isFinite(duration) || duration < 0) throw new Error('Invalid duration response');
          setFormDuration(duration);
          setDurationState('success');
        })
        .catch(() => {
          if (cancelled) return;
          setFormDuration(null);
          setDurationState('error');
        });
      return () => { cancelled = true; };
    } else {
      setFormDuration(null);
      setDurationState('idle');
    }
  }, [form.startDate, form.endDate, isHalfDay]);

  const getConflicts = (currentLeave: any) => {
    if (currentLeave.status === 'REJECTED' || currentLeave.status === 'CANCELLED') return [];
    const currentStart = new Date(currentLeave.startDate);
    const currentEnd = new Date(currentLeave.endDate);

    return leaves.filter((other: any) => {
      if (other.id === currentLeave.id) return false;
      if (other.status === 'REJECTED' || other.status === 'CANCELLED') return false;
      if (other.user?.department?.id !== currentLeave.user?.department?.id) return false;

      const otherStart = new Date(other.startDate);
      const otherEnd = new Date(other.endDate);
      return !(currentEnd < otherStart || currentStart > otherEnd);
    });
  };

  const checkApprovalAllowed = (leave: any) => {
    if (!user) return { allowed: false, reason: 'Not logged in' };
    return { allowed: leave.viewerCanApprove === true, reason: 'Not in your approval queue' };
  };

  // The server lets only the requester cancel, and only while the request is Pending.
  const canCancelOwn = (leave: any) => !!user && leave.userId === user.id && leave.status === 'PENDING';

  const queryParams = tab === 'mine' ? { userId: user?.id } : tab === 'pending' ? { status: 'PENDING', actionable: 'true' } : {};

  const { data: leaveData, isLoading, isError, error: leaveError, refetch, isFetching } = useQuery({
    queryKey: ['leave', 'requests', user?.id ?? 'anonymous', _roleName, tab],
    queryFn: () => leaveApi.getAll(queryParams) as Promise<any>,
    enabled: !!user,
    retry: retryLeaveRead,
    retryDelay: transientQueryRetryDelay,
  });
  // API returns { items, total, page, limit, totalPages } — unwrap for backward compat
  const leaves: any[] = Array.isArray(leaveData) ? leaveData : (leaveData?.items ?? []);

  const {
    data: stats,
    isLoading: loadingStats,
    isError: statsFailed,
    refetch: refetchStats,
    isFetching: fetchingStats,
  } = useQuery({
    queryKey: ['leave', 'stats', user?.id ?? 'anonymous', _roleName],
    queryFn: () => leaveApi.getStats() as Promise<any>,
    enabled: !!user,
    retry: retryLeaveRead,
    retryDelay: transientQueryRetryDelay,
  });

  const {
    data: myBalance,
    isLoading: loadingMyBalance,
    isError: myBalanceFailed,
    refetch: refetchMyBalance,
    isFetching: fetchingMyBalance,
  } = useQuery({
    queryKey: ['my-leave-balance', user?.id, 'generic'],
    queryFn: () => leaveApi.getBalance() as Promise<any>,
    enabled: !!user,
    retry: retryLeaveRead,
    retryDelay: transientQueryRetryDelay,
  });

  // Structured errors open the remediation dialog over the leave form, which
  // keeps every value (spec §11.3). Other errors keep their existing toast.
  const remediation = useRemediation();
  const remediationRunner = useMemo(createRemediationActionRunner, []);

  const refreshLeaveViews = () => {
    qc.invalidateQueries({ queryKey: ['leave', 'requests'] });
    qc.invalidateQueries({ queryKey: ['leave', 'stats'] });
    qc.invalidateQueries({ queryKey: ['my-leave-balance'] });
  };

  const createMutation = useMutation({
    mutationFn: (data: any) => leaveApi.create(data),
    onSuccess: () => {
      toast.success('Leave request submitted!');
      refreshLeaveViews();
      setShowNew(false);
      setForm({ type: 'ANNUAL', startDate: '', endDate: '', reason: '', submissionMode: 'STANDARD' });
    },
    onError: (err: any) => {
      if (remediation.openFrom(err)) return;
      toast.error('Failed to submit leave request');
    },
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => leaveApi.approve(id),
    onSuccess: () => {
      toast.success('Approved!');
      refreshLeaveViews();
    },
    onError: (err: any) => {
      if (remediation.openFrom(err)) return;
      toast.error(err?.message || 'You do not have permission to perform this action.');
    },
  });

  const closeReject = () => {
    setRejectingId(null);
    setRejectingLeave(null);
    setRejectReason('');
  };

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => leaveApi.reject(id, reason),
    onSuccess: () => {
      toast.success('Rejected');
      closeReject();
      refreshLeaveViews();
    },
    onError: (err: any) => {
      if (remediation.openFrom(err)) return;
      closeReject();
      toast.error(err?.message || 'You do not have permission to perform this action.');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => leaveApi.cancel(id),
    onSuccess: () => {
      toast.success('Leave request cancelled');
      setCancellingLeave(null);
      refreshLeaveViews();
      qc.invalidateQueries({ queryKey: ['comp-off-mine'] });
    },
    onError: (err: any) => {
      if (remediation.openFrom(err)) return;
      setCancellingLeave(null);
      toast.error(err?.message || 'The request could not be cancelled.');
    },
  });

  const evidenceMutation = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => leaveApi.submitEvidence(id, file),
    onSuccess: () => {
      toast.success('Emergency Leave evidence uploaded');
      qc.invalidateQueries({ queryKey: ['leave'] });
    },
    onError: (err: any) => {
      if (remediation.openFrom(err)) return;
      toast.error(err?.message || 'Evidence could not be uploaded. The leave request is unchanged.');
    },
  });

  const handleRejectClick = (leave: any) => {
    setRejectingId(leave.id);
    setRejectingLeave(leave);
    setRejectReason('');
  };

  const handleRejectConfirm = () => {
    if (!rejectingId) return;
    rejectMutation.mutate({ id: rejectingId, reason: rejectReason.trim() || undefined });
  };

  const closeApply = () => {
    setShowNew(false);
    setIsHalfDay(false);
    setHalfDayType('FIRST_HALF');
  };

  // Form: computed duration + balance check. Unknown values never become zero.
  const knownBalance = knownNumber(myBalance?.balance);
  const lowBalance = knownBalance != null && knownBalance <= 2;
  const compOffShortfall =
    form.type === 'COMP_OFF' && formDuration != null && availableCompOff != null && formDuration > 0 && formDuration > availableCompOff;

  const exceedsBalance =
    !SEPARATELY_FUNDED_TYPES.includes(form.type) &&
    knownBalance != null &&
    formDuration != null &&
    formDuration > 0 &&
    formDuration > knownBalance;

  const leaveErrorView = presentLeaveError(leaveError);
  const statCount = (value: unknown) => (loadingStats || statsFailed ? null : knownNumber(value));
  const rejectFirstName = (rejectingLeave?.user?.name ?? '').trim().split(/\s+/)[0] || 'the employee';

  const tabs = isManager
    ? [
        { key: 'pending', label: 'Needs action', badge: knownNumber(stats?.pending) },
        { key: 'all',     label: 'All requests' },
        { key: 'mine',    label: 'My requests'  },
      ]
    : [
        { key: 'mine', label: 'My requests' },
      ];

  return (
    <div className="apex-tickets apex-green-section apex-leave-page min-w-0 space-y-4">
      <TicketsHero
        title="Leave"
        kpiLabel="Leave requests by status"
        tones={LEAVE_TONE}
        kpiColumns={4}
        actions={<>
          {canGrantCompOff && (
            <button type="button" onClick={() => setShowCompOff(true)} className="apex-btn-new-ticket">
              <Plus size={16} strokeWidth={1.8} />Grant comp off
            </button>
          )}
          <button type="button" onClick={() => setShowNew(true)} className="apex-btn-new-ticket">
            <Plus size={16} strokeWidth={1.8} />Apply leave
          </button>
        </>}
        kpis={[
          { key: 'ALL', count: statCount(stats?.total) },
          { key: 'PENDING', count: statCount(stats?.pending) },
          { key: 'APPROVED', count: statCount(stats?.approved) },
          { key: 'REJECTED', count: statCount(stats?.rejected) },
        ]}
      />

      {statsFailed && (
        <div role="status" className="ui-tone-yellow flex flex-wrap items-center justify-between gap-3 rounded-[14px] border px-4 py-3">
          <div>
            <p className="text-[14px] font-semibold">Request summary unavailable</p>
            <p className="text-[12px]">The dashes above mean the summary could not be loaded; they are not zero counts.</p>
          </div>
          <button onClick={() => refetchStats()} className={cn(peopleBtn.outline, peopleBtn.small)} disabled={fetchingStats}>
            {fetchingStats ? 'Retrying…' : 'Retry summary'}
          </button>
        </div>
      )}

      {/* My leave balance — one strip under the hero (board 6) */}
      <section className={cn(sectionCls, 'flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4')} aria-label="My leave balance">
        <div className="flex min-w-[180px] flex-col gap-0.5">
          <span className="text-[12px] font-bold text-[var(--text-secondary)]">My leave balance</span>
          {loadingMyBalance ? (
            <span className="mt-1 block h-8 w-32 animate-pulse rounded-[8px] bg-[var(--bg-tertiary)]" aria-label="Loading balance" />
          ) : myBalanceFailed ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-semibold text-[var(--color-danger)]">Balance unavailable</span>
              <span className="text-[12px] text-[var(--text-secondary)]">Your balance has not been treated as zero.</span>
              <button onClick={() => refetchMyBalance()} className={cn(peopleBtn.outline, peopleBtn.small)} disabled={fetchingMyBalance}>
                {fetchingMyBalance ? 'Retrying…' : 'Retry'}
              </button>
            </div>
          ) : myBalance ? (
            <span className="flex flex-wrap items-baseline gap-1.5">
              <b className="text-[28px] font-bold leading-9 tabular-nums" style={{ color: lowBalance ? 'var(--color-danger)' : 'var(--accent-text)' }}>
                {metricText(myBalance.balance)}
              </b>
              <span className="text-[14px] text-[var(--text-secondary)]">days remaining</span>
              {lowBalance && (
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--color-danger)]">
                  <AlertTriangle size={12} /> Low balance
                </span>
              )}
            </span>
          ) : (
            <span className="text-[14px] text-[var(--text-secondary)]">Balance unavailable</span>
          )}
        </div>
        {[
          { label: 'Allocated', value: myBalance && !myBalanceFailed ? `${metricText(myBalance.allocation)}d` : '—' },
          { label: 'Used', value: myBalance && !myBalanceFailed ? `${metricText(myBalance.approved)}d` : '—' },
          { label: 'Pending', value: myBalance && !myBalanceFailed ? `${metricText(myBalance.pending)}d` : '—' },
        ].map((item) => (
          <div key={item.label} className="flex flex-col gap-0.5 border-l border-[var(--border-primary)] pl-6">
            {loadingMyBalance
              ? <span className="block h-7 w-12 animate-pulse rounded-[8px] bg-[var(--bg-tertiary)]" />
              : <b className="text-[20px] font-bold leading-7 tabular-nums text-[var(--accent-text)]">{item.value}</b>}
            <span className="text-[12px] text-[var(--text-secondary)]">{item.label}</span>
          </div>
        ))}
        <div className="flex flex-col gap-0.5 border-l border-[var(--border-primary)] pl-6">
          {loadingCompOff ? (
            <span className="block h-7 w-12 animate-pulse rounded-[8px] bg-[var(--bg-tertiary)]" />
          ) : compOffFailed || availableCompOff == null ? (
            <span className="flex items-center gap-2">
              <b className="text-[20px] font-bold leading-7 text-[var(--text-secondary)]" title="Comp off credits could not be loaded; not treated as zero">—</b>
              {compOffFailed && (
                <button type="button" onClick={() => refetchCompOff()} className="text-[12px] font-semibold text-[var(--accent-text)] underline" disabled={fetchingCompOff}>
                  {fetchingCompOff ? 'Retrying…' : 'Retry'}
                </button>
              )}
            </span>
          ) : (
            <b className="text-[20px] font-bold leading-7 tabular-nums text-[var(--accent-text)]">{Number(availableCompOff.toFixed(2))}</b>
          )}
          <span className="text-[12px] text-[var(--text-secondary)]">Comp off credits</span>
        </div>
      </section>

      {/* Requests — full width (board 6) */}
      <section className={cn(sectionCls, 'p-5')}>
        <div role="tablist" aria-label="Leave requests" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--border-primary)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tabs.map(({ key, label, badge }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key as any)}
              className={cn(
                '-mb-px inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 px-3 text-[14px] font-semibold transition-colors',
                tab === key
                  ? 'border-[var(--accent)] text-[var(--accent-text)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              )}
            >
              {label}
              {badge != null && badge > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-[var(--border-primary)] bg-[var(--surface-card)] px-1.5 text-[12px] font-bold text-[var(--accent-text)]">
                  {badge}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="mt-4">
          {isLoading ? (
            <div className="space-y-2" aria-label="Loading leave requests">
              {[1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3 rounded-[14px] border border-[var(--border-primary)] p-3.5">
                  <span className="h-8 w-8 animate-pulse rounded-full bg-[var(--bg-tertiary)]" />
                  <span className="flex-1 space-y-2">
                    <span className="block h-3.5 w-1/3 animate-pulse rounded-[8px] bg-[var(--bg-tertiary)]" />
                    <span className="block h-3 w-2/3 animate-pulse rounded-[8px] bg-[var(--bg-tertiary)]" />
                  </span>
                </div>
              ))}
            </div>
          ) : isError ? (
            <div className="flex min-h-48 flex-col items-center justify-center gap-2 px-6 py-8 text-center" role="alert">
              <AlertTriangle size={24} style={{ color: 'var(--color-danger)' }} />
              <p className="text-[16px] font-bold text-[var(--text-primary)]">{leaveErrorView.title}</p>
              <p className="max-w-md text-[14px] text-[var(--text-secondary)]">{leaveErrorView.message}</p>
              {leaveErrorView.canRetry && (
                <button onClick={() => refetch()} disabled={isFetching} className={cn(peopleBtn.outline, 'mt-2')}>
                  {isFetching ? 'Retrying…' : 'Retry'}
                </button>
              )}
            </div>
          ) : Array.isArray(leaves) && leaves.length > 0 ? (
            <div className="space-y-2">
              {leaves.map((leave: any) => {
                const conflicts = getConflicts(leave);
                const duration: number | null = typeof leave.duration === 'number' ? leave.duration : null;
                const balanceData = balances[leave.userId];
                const isLoadingBalance = loadingBalances[leave.userId];
                const approvalState = checkApprovalAllowed(leave);
                const open = expandedId === leave.id;
                const roleName = leave.user?.role?.name ?? null;

                return (
                  <div key={leave.id} className={cn('rounded-[14px] border bg-[var(--surface-card)] transition-colors', open ? 'border-[var(--accent-border,#C9D6EA)]' : 'border-[var(--border-primary)]')}>
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={open}
                      onClick={() => toggleExpand(leave.id, leave.userId)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleExpand(leave.id, leave.userId); }
                      }}
                      className="relative flex cursor-pointer flex-wrap items-center gap-3 px-3.5 py-3 sm:flex-nowrap"
                    >
                      <span className="inline-flex h-8 w-8 flex-none items-center justify-center rounded-full bg-[var(--nm-fill,var(--apex-brand,#18468B))] text-[12px] font-bold text-white">
                        {getInitials(leave.user?.name || '')}
                      </span>
                      <div className="min-w-0 flex-1 max-sm:pr-7">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <b className="text-[14px] text-[var(--text-primary)]">{leave.user?.name}</b>
                          <RoleBadge role={roleName ?? 'EMPLOYEE'} />
                          <span className="inline-flex h-6 items-center rounded-full bg-[var(--accent-subtle)] px-2.5 text-[12px] font-semibold text-[var(--text-primary)]">{typeWords(leave.type)}</span>
                          {leave.submissionMode === 'EMERGENCY' && <Pill tone="red">Emergency · Annual leave</Pill>}
                          {leave.isLateSubmission === true && <Pill tone="yellow">Late submission · review required</Pill>}
                          {leave.setupStatus === 'POLICY_SETUP_PENDING' && <Pill tone="yellow">Policy setup pending</Pill>}
                        </div>
                        <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                          {formatDate(leave.startDate)} – {formatDate(leave.endDate)}
                          {leave.user?.department && <> · {leave.user.department.name}</>}
                          {leave.reason && <> · {leave.reason}</>}
                        </p>
                        {leave.status === 'REJECTED' && leave.rejectionReason && (
                          <p className="mt-0.5 text-[12px] text-[var(--color-danger)]" data-testid="leave-rejection-reason">
                            Reason: “{leave.rejectionReason}”{leave.rejectedByName ? ` — ${leave.rejectedByName}` : ''}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-none items-center gap-2 max-sm:w-full max-sm:flex-wrap" onClick={(e) => e.stopPropagation()}>
                        <Pill tone={STATUS_TONE[leave.status] ?? 'grey'}>{LEAVE_STATUS_LABELS[leave.status] ?? leave.status}</Pill>
                        {canCancelOwn(leave) && (
                          <button
                            type="button"
                            onClick={() => setCancellingLeave(leave)}
                            disabled={cancelMutation.isPending}
                            className={cn(peopleBtn.danger, peopleBtn.small)}
                            aria-label="Cancel request"
                            title="Cancel request"
                          >
                            <X size={14} /> Cancel
                          </button>
                        )}
                        {approvalState.allowed && (
                          <>
                            <button
                              type="button"
                              onClick={() => approveMutation.mutate(leave.id)}
                              disabled={approveMutation.isPending}
                              className={cn(peopleBtn.primary, peopleBtn.small)}
                            >
                              <Check size={14} /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleRejectClick(leave); }}
                              disabled={rejectMutation.isPending}
                              className={cn(peopleBtn.danger, peopleBtn.small)}
                            >
                              <X size={14} /> Reject
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          aria-label={open ? 'Hide details' : 'Show details'}
                          onClick={() => toggleExpand(leave.id, leave.userId)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] max-sm:absolute max-sm:right-2 max-sm:top-2.5"
                        >
                          <ChevronDown size={16} className={cn('transition-transform', open && 'rotate-180')} />
                        </button>
                      </div>
                    </div>

                    {/* Expandable details */}
                    {open && (
                      <div className="space-y-3 border-t border-[var(--border-primary)] px-3.5 py-3 text-[12px] text-[var(--text-primary)]">
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          <div className="space-y-1.5">
                            <p className={detailLabel}>Employment context</p>
                            <p><span className="text-[var(--text-secondary)]">Role:</span> <span className="font-semibold">{roleWords(roleName ?? 'EMPLOYEE')}</span></p>
                            <p><span className="text-[var(--text-secondary)]">Department:</span> <span className="font-semibold">{leave.user?.department?.name ?? 'None'}</span></p>
                            <p><span className="text-[var(--text-secondary)]">Reporting TL/Manager:</span> <span className="font-semibold">{leave.user?.teamLeadName || leave.user?.reportingManager || 'N/A'}</span></p>
                          </div>
                          <div className="space-y-1.5">
                            <p className={detailLabel}>Request details</p>
                            <p><span className="text-[var(--text-secondary)]">Duration:</span> <span className="font-semibold">{duration === null ? 'Unavailable — calendar setup required' : `${duration} working days`}{duration !== null && leave.isHalfDay && ` (Half-day: ${leave.halfDayType || 'First Half'})`}</span></p>
                            <p><span className="text-[var(--text-secondary)]">Reason:</span> <span>{leave.reason}</span></p>
                            <p data-testid="leave-setup-status" data-setup-status={leave.setupStatus ?? 'LEGACY_UNASSESSED'}><span className="text-[var(--text-secondary)]">Policy check:</span> <span>{displayLeaveSetupStatus(leave.setupStatus).label}</span></p>
                            {leave.workflow?.currentApprover && leave.status === 'PENDING' && (
                              <p data-testid="leave-current-approver"><span className="text-[var(--text-secondary)]">Current approver:</span> <span className="font-semibold">{leave.workflow.currentApprover.name}</span></p>
                            )}
                            {leave.workflow?.fallbackReason && (
                              <p data-testid="leave-fallback-reason"><span className="text-[var(--text-secondary)]">Routing:</span> <span>{leave.workflow.fallbackReason}</span></p>
                            )}
                            {leave.workflow?.reviewStatus === 'LATE_SUBMISSION_REVIEW_REQUIRED' && (
                              <p><span className="text-[var(--text-secondary)]">Review:</span> <span>Late submission. Your approver reviews it; no salary deduction or extra workdays apply.</span></p>
                            )}
                            {leave.setupStatus === 'POLICY_SETUP_PENDING' && (
                              <p><span className="text-[var(--text-secondary)]">Status:</span> <span>Received. Awaiting leave setup by HR/Admin; nothing is deducted until it is settled.</span></p>
                            )}
                            {leave.submissionMode === 'EMERGENCY' && leave.reviewDueOn && leave.status === 'PENDING' && (
                              <p data-testid="leave-review-due"><span className="text-[var(--text-secondary)]">Review due:</span> <span>{formatDate(leave.reviewDueOn)}</span></p>
                            )}
                            {leave.submissionMode === 'EMERGENCY' && <p><span className="text-[var(--text-secondary)]">Emergency evidence:</span> <span>{leave.evidenceSubmittedAt ? `Submitted ${formatDate(leave.evidenceSubmittedAt)}` : `Due ${leave.evidenceDueOn ? formatDate(leave.evidenceDueOn) : 'after submission'}`}</span></p>}
                            {leave.status !== 'PENDING' && (
                              <p><span className="text-[var(--text-secondary)]">Processed by:</span> <span className="font-semibold">{leave.approvedBy || leave.rejectedByName || leave.rejectedBy || 'System'}</span></p>
                            )}
                          </div>
                        </div>

                        {leave.submissionMode === 'EMERGENCY' && leave.userId === user?.id && !leave.evidenceSubmittedAt && (
                          <div className="ui-tone-yellow rounded-[12px] border p-3">
                            <label htmlFor={`leave-evidence-${leave.id}`} className="font-semibold">Upload Emergency Leave evidence</label>
                            <p className="mt-1">PDF, JPG, PNG or WebP, up to 10 MB. Your leave remains protected while review is pending.</p>
                            <input id={`leave-evidence-${leave.id}`} name="leaveEvidence" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={evidenceMutation.isPending} onChange={(e) => { const file = e.target.files?.[0]; if (file) evidenceMutation.mutate({ id: leave.id, file }); }} className="mt-2 block w-full text-[12px]" />
                          </div>
                        )}

                        {/* Leave balance decision support */}
                        <div className="border-t border-[var(--border-primary)] pt-3">
                          <p className={cn(detailLabel, 'mb-1.5')}>Leave balance decision support</p>
                          {isLoadingBalance ? (
                            <p className="animate-pulse text-[var(--text-secondary)]">Loading leave balance details...</p>
                          ) : balanceErrors[leave.userId] ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-[var(--text-secondary)]">Leave balance unavailable. No zero balance has been assumed.</p>
                              <button onClick={() => loadBalance(leave.userId)} className={cn(peopleBtn.outline, peopleBtn.small)}>
                                Retry
                              </button>
                            </div>
                          ) : balanceData ? (
                            <div className="flex w-fit flex-wrap items-center gap-x-6 gap-y-2 rounded-[12px] border border-[var(--border-primary)] p-2.5">
                              {[
                                ['Quota', `${dayAmount(balanceData.allocation)} days`],
                                ['Approved', `${dayAmount(balanceData.approved)} days`],
                                ['Pending', `${dayAmount(balanceData.pending)} days`],
                                ['Balance Before', `${dayAmount(balanceData.balance)} days`],
                              ].map(([label, value]) => (
                                <div key={label}>
                                  <p className="text-[var(--text-secondary)]">{label}</p>
                                  <p className="font-bold">{value}</p>
                                </div>
                              ))}
                              <div>
                                <p className="text-[var(--text-secondary)]">Balance After Approval</p>
                                <p className="font-bold" style={{ color: duration !== null && balanceData.balance - duration < 0 ? 'var(--color-danger)' : 'var(--color-success)' }}>
                                  {duration === null ? 'Unavailable' : `${dayAmount(Math.max(0, balanceData.balance - duration))} days`}
                                </p>
                              </div>
                            </div>
                          ) : (
                            <p className="text-[var(--text-secondary)]">Failed to load leave balance.</p>
                          )}
                        </div>

                        {/* Conflict / Overlap warning */}
                        {conflicts.length > 0 && (
                          <div className="ui-tone-yellow flex items-start gap-1.5 rounded-[12px] border p-2">
                            <AlertTriangle size={14} className="mt-px flex-none" />
                            <span><b>Overlap conflict:</b> {conflicts.map((c: any) => c.user?.name).join(', ')} {conflicts.length === 1 ? 'is' : 'are'} also on leave during this period.</span>
                          </div>
                        )}

                        {/* Read-only explanations */}
                        {!approvalState.allowed && leave.status === 'PENDING' && (
                          <div className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--text-secondary)]" />
                            <span>Approval disabled: {approvalState.reason}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex min-h-[200px] flex-col items-center justify-center gap-3 px-6 py-8 text-center">
              {tab === 'pending' ? (
                <>
                  <CheckCircle size={24} style={{ color: 'var(--nm-green, #2E7D4F)' }} aria-hidden="true" />
                  <b className="text-[16px] text-[var(--text-primary)]">No requests need action</b>
                </>
              ) : tab === 'mine' ? (
                <>
                  <Plane size={24} className="text-[var(--text-secondary)]" aria-hidden="true" />
                  <b className="text-[16px] text-[var(--text-primary)]">No leave requests yet</b>
                  <button type="button" onClick={() => setShowNew(true)} className={peopleBtn.primary}>
                    <Plus size={16} /> Apply leave
                  </button>
                </>
              ) : (
                <>
                  <Plane size={24} className="text-[var(--text-secondary)]" aria-hidden="true" />
                  <b className="text-[16px] text-[var(--text-primary)]">No requests found</b>
                </>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Grant comp off (HR / Admin / Super Admin) — a form: closes only with × or Cancel. */}
      {showCompOff && canGrantCompOff && (
        <PeoplePopup
          title="Grant comp off"
          icon={<Plus size={18} />}
          width={480}
          labelledBy="grant-comp-off-title"
          dismissPolicy="data-entry"
          onClose={() => setShowCompOff(false)}
        >
          <CompOffGrantPanel onClose={() => setShowCompOff(false)} />
        </PeoplePopup>
      )}

      {/* Apply for leave — a form: closes only with × or Cancel. */}
      {showNew && (
        <PeoplePopup
          title="Apply for leave"
          icon={<Plane size={18} />}
          width={560}
          labelledBy="apply-leave-title"
          dismissPolicy="data-entry"
          busy={createMutation.isPending}
          onClose={closeApply}
          footer={<>
            <button type="button" onClick={closeApply} className={peopleBtn.outline}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (form.startDate && form.endDate && form.reason) {
                  createMutation.mutate({ ...form, isHalfDay, halfDayType: isHalfDay ? halfDayType : undefined });
                }
              }}
              disabled={createMutation.isPending || !form.startDate || !form.endDate || !form.reason || exceedsBalance || compOffShortfall}
              className={peopleBtn.primary}
            >
              <Send size={16} />
              {createMutation.isPending ? 'Submitting...' : exceedsBalance ? 'Balance exceeded' : compOffShortfall ? 'Not enough comp off' : 'Submit request'}
            </button>
          </>}
        >
          {/* Balance context */}
          {myBalance && (
            <div className="flex items-center gap-2 rounded-[12px] bg-[var(--bg-tertiary)] px-3 py-2 text-[12px]">
              <Info size={14} className="flex-none text-[var(--accent-text)]" />
              <span className="text-[var(--text-secondary)]">
                You have <strong style={{ color: lowBalance ? 'var(--color-danger)' : 'var(--accent-text)' }}>{metricText(myBalance.balance)} days</strong> remaining
                {knownNumber(myBalance.pending) != null && myBalance.pending > 0 && ` (${myBalance.pending}d pending)`}
                {' '}· Allocation: {metricText(myBalance.allocation)}d · Used: {metricText(myBalance.approved)}d
              </span>
            </div>
          )}
          {myBalanceFailed && (
            <div className="ui-tone-yellow rounded-[12px] border px-3 py-2 text-[12px]">
              Leave balance is unavailable. You may still submit; the server will validate your entitlement.
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="leave-type" className={labelCls}>Leave type</label>
              <Select id="leave-type" value={form.type} onChange={(e) => setForm(f => ({ ...f, type: e.target.value }))} className="w-full" triggerClassName="apex-select w-full">
                {leaveTypeOptions.map(t =><option key={t} value={t}>{t.replace('_', ' ')}</option>)}
              </Select>
            </div>
            <div className="flex flex-col">
              <span className={cn(labelCls, 'max-sm:hidden')} aria-hidden="true">&nbsp;</span>
              <label className="flex min-h-10 cursor-pointer items-center gap-2 text-[14px] text-[var(--text-primary)]">
                <input type="checkbox" name="emergencySubmission" checked={form.submissionMode === 'EMERGENCY'} onChange={(e) => setForm((f) => ({ ...f, submissionMode: e.target.checked ? 'EMERGENCY' : 'STANDARD', type: e.target.checked ? 'ANNUAL' : f.type }))} className="rounded" />
                Emergency submission
              </label>
            </div>
          </div>
          {form.submissionMode === 'EMERGENCY' && (
            <p className="text-[12px] text-[var(--text-secondary)]">Same-day submission is allowed and provisionally protected. TL/Manager approval and HR visibility are still recorded.</p>
          )}

          {form.type === 'COMP_OFF' && (
            <div
              className={cn(
                'flex items-start gap-2 rounded-[12px] border px-3 py-2 text-[12px] font-medium',
                compOffShortfall ? 'ui-tone-red' : 'ui-tone-green',
              )}
            >
              {compOffShortfall
                ? <AlertTriangle size={12} className="mt-0.5 flex-shrink-0" />
                : <Info size={12} className="mt-0.5 flex-shrink-0" />}
              <span>
                {loadingCompOff || fetchingCompOff
                  ? 'Checking available comp off credits…'
                  : compOffFailed || availableCompOff == null
                    ? 'Comp off balance is unavailable. The server will validate your entitlement when you submit.'
                    : `${availableCompOff} comp off credit${availableCompOff === 1 ? '' : 's'} available.`}
                {compOffShortfall
                  ? ` This request needs ${formDuration}. Comp off is all-or-nothing, so it cannot be part-funded.`
                  : availableCompOff != null ? ' The soonest-to-expire credits are used first.' : ''}
              </span>
              {compOffFailed && (
                <button type="button" onClick={() => refetchCompOff()} className="ml-auto underline" disabled={fetchingCompOff}>
                  {fetchingCompOff ? 'Retrying…' : 'Retry'}
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="leave-start" className={labelCls}>Start date *</label>
              <input id="leave-start" type="date" value={form.startDate} onChange={(e) => setForm(f => ({ ...f, startDate: e.target.value }))} className="apex-input" />
            </div>
            <div>
              <label htmlFor="leave-end" className={labelCls}>End date *</label>
              <input id="leave-end" type="date"
                value={form.endDate}
                min={form.startDate || undefined}
                onChange={(e) => setForm(f => ({ ...f, endDate: e.target.value }))}
                className="apex-input"
              />
            </div>
          </div>

          {/* Half-day toggle */}
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer select-none items-center gap-2">
              <input
                type="checkbox"
                checked={isHalfDay}
                onChange={(e) => setIsHalfDay(e.target.checked)}
                className="rounded"
              />
              <span className="text-[14px] text-[var(--text-primary)]">Half day</span>
            </label>
            {isHalfDay && (
              <div className="relative min-w-[200px] flex-1">
                <Select
                  aria-label="Which half"
                  value={halfDayType}
                  onChange={(e) => setHalfDayType(e.target.value as 'FIRST_HALF' | 'SECOND_HALF')}
                  className="w-full"
                  triggerClassName="apex-select w-full text-[14px]"
                >
                  <option value="FIRST_HALF">First Half (Morning)</option>
                  <option value="SECOND_HALF">Second Half (Afternoon)</option>
                </Select>
              </div>
            )}
          </div>

          {/* Duration preview */}
          {durationState === 'loading' && (
            <div className="rounded-[12px] border border-[var(--border-primary)] bg-[var(--bg-tertiary)] px-3 py-2 text-[12px] text-[var(--text-secondary)]">
              Calculating working-day duration…
            </div>
          )}

          {durationState === 'error' && (
            <div className="ui-tone-yellow rounded-[12px] border px-3 py-2 text-[12px]">
              Duration is unavailable. It has not been treated as zero; the server will validate the dates on submission.
            </div>
          )}

          {formDuration != null && formDuration > 0 && (
            <div className={cn('flex items-center gap-2 rounded-[12px] border px-3 py-2 text-[12px] font-semibold', exceedsBalance ? 'ui-tone-red' : 'ui-tone-green')}>
              {exceedsBalance
                ? <AlertTriangle size={12} className="flex-shrink-0" />
                : <CheckCircle size={12} className="flex-shrink-0" />
              }
              <span>
                This request = <strong>{formDuration} working day{formDuration !== 1 ? 's' : ''}</strong>
                {isHalfDay && ' (half-day)'}
                {exceedsBalance && ` — exceeds your remaining balance of ${dayAmount(myBalance?.balance ?? 0)} days`}
                {!exceedsBalance && knownBalance != null && ` · ${dayAmount(knownBalance - formDuration)} days remaining after`}
              </span>
            </div>
          )}

          <div>
            <label htmlFor="leave-reason" className={labelCls}>Reason *</label>
            <textarea id="leave-reason" value={form.reason} onChange={(e) => setForm(f => ({ ...f, reason: e.target.value }))} className="apex-textarea" rows={3} placeholder="Brief reason for leave..." />
          </div>

          {/* What happens after submission: only for Emergency Leave and Comp Off (the usual route needs no note). */}
          {(form.submissionMode === 'EMERGENCY' || form.type === 'COMP_OFF') && (
            <p className="text-[12px] text-[var(--text-secondary)]">
              {form.submissionMode === 'EMERGENCY' ? <>Emergency Leave is provisionally protected immediately, but your Team Lead or Manager must still decide it and HR can review the evidence.</> : <>Goes to your Team Lead, then your Manager (straight to the Manager if there is no Team Lead). HR gets a record once approved.</>}
            </p>
          )}
        </PeoplePopup>
      )}

      {/* Reject — a form with an optional reason: closes only with × or Cancel. */}
      {rejectingId && (
        <PeoplePopup
          title="Reject leave request?"
          icon={<XCircle size={18} style={{ color: 'var(--color-danger)' }} />}
          width={440}
          labelledBy="reject-leave-title"
          dismissPolicy="data-entry"
          busy={rejectMutation.isPending}
          onClose={closeReject}
          footer={<>
            <button type="button" onClick={closeReject} disabled={rejectMutation.isPending} className={peopleBtn.outline}>
              Cancel
            </button>
            <button type="button" onClick={handleRejectConfirm} disabled={rejectMutation.isPending} className={peopleBtn.danger}>
              <X size={16} /> {rejectMutation.isPending ? 'Rejecting...' : 'Reject'}
            </button>
          </>}
        >
          <p className="text-[14px] text-[var(--text-primary)]">
            {rejectingLeave
              ? <>Reject <b>{rejectingLeave.user?.name ?? 'this employee'}</b>’s {typeWords(rejectingLeave.type).toLowerCase()} leave {formatDate(rejectingLeave.startDate) === formatDate(rejectingLeave.endDate) ? 'on' : 'for'} {dateRange(rejectingLeave.startDate, rejectingLeave.endDate)}? This cannot be undone.</>
              : <>You are about to reject this leave request. This cannot be undone.</>}
          </p>
          <div>
            <label htmlFor="leave-reject-reason" className={labelCls}>Reason (optional, shown to {rejectFirstName})</label>
            <textarea
              id="leave-reject-reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              maxLength={REJECTION_REASON_MAX}
              className="apex-textarea"
              rows={3}
              placeholder="Why it is rejected"
            />
          </div>
        </PeoplePopup>
      )}

      {/* Cancel your own Pending request — a confirmation: Escape keeps the request. */}
      {cancellingLeave && (
        <PeoplePopup
          title="Cancel this leave request?"
          icon={<X size={18} style={{ color: 'var(--color-danger)' }} />}
          width={420}
          labelledBy="cancel-leave-title"
          dismissPolicy="confirmation"
          busy={cancelMutation.isPending}
          onClose={() => setCancellingLeave(null)}
          footer={<>
            <button type="button" onClick={() => setCancellingLeave(null)} disabled={cancelMutation.isPending} className={peopleBtn.outline}>
              Keep request
            </button>
            <button type="button" onClick={() => cancelMutation.mutate(cancellingLeave.id)} disabled={cancelMutation.isPending} className={peopleBtn.danger}>
              <X size={16} /> {cancelMutation.isPending ? 'Cancelling...' : 'Cancel request'}
            </button>
          </>}
        >
          <p className="text-[14px] text-[var(--text-primary)]">
            Cancel your {typeWords(cancellingLeave.type).toLowerCase()} leave request for <b>{dateRange(cancellingLeave.startDate, cancellingLeave.endDate)}</b>? It is taken off your manager’s list and your pending days go back.
          </p>
        </PeoplePopup>
      )}
      <RemediationDialog {...remediation.dialogProps} runAction={remediationRunner} />
    </div>
  );
}
