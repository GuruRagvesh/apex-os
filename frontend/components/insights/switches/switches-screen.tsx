'use client';

// Insights dashboards: switches. Super Admin only (owner's decision, 23 Nov 2026).
//
// Ten rows in dashboard number order: number and name, who can open it when
// on, On/Off, the switch, and the last change (who, when, why) or "Never
// changed (default Off)". A change opens a confirmation dialog that asks for
// a reason (3–500 characters) and, when turning on, names who will see data.
// Anyone else sees "Not available yet" and no request is sent.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { ToggleRight } from 'lucide-react';
import { formatCompanyDate } from '@/lib/company-date';
import { insightsKeys, isNotAvailableError } from '../insights-api';
import { INSIGHTS_DASHBOARDS } from '../insights-nav';
import { LoadFailed, NotAvailable } from '../insights-notes';
import { cardBoxStyle, DashboardNumber, IconSquare } from '../kit-parts';
import { NB, NB_GAP, NB_TEXT } from '../tokens';
import { REASON_MAX, REASON_MIN, readersInWords, switchesApi, switchesKey, type SwitchRow } from './switches-api';

const ORDERED = [...INSIGHTS_DASHBOARDS].sort((a, b) => a.number.localeCompare(b.number));

interface Pending {
  row: SwitchRow;
  name: string;
  enabled: boolean;
}

export function InsightsSwitchesScreen() {
  const { user, hasHydrated } = useAuthStore();
  const role = (user?.role as { name?: string } | undefined)?.name ?? (typeof user?.role === 'string' ? user.role : '');
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const query = useQuery({
    queryKey: switchesKey,
    queryFn: () => switchesApi.list(),
    enabled: hasHydrated && isSuperAdmin,
    retry: false,
  });
  const [pending, setPending] = useState<Pending | null>(null);

  if (hasHydrated && !isSuperAdmin) return <NotAvailable />;
  if (query.isError) return isNotAvailableError(query.error) ? <NotAvailable /> : <LoadFailed onRetry={() => void query.refetch()} />;

  const rows = query.data?.dashboards;
  const loading = !rows;

  return (
    <div data-nb="dashboard" data-nb-page="switches" className="flex flex-col [container-type:inline-size]" style={{ gap: NB_GAP, color: NB.text }}>
      <header className="flex items-start gap-3 p-5" style={cardBoxStyle(false)}>
        <IconSquare icon={ToggleRight} size={40} />
        <div className="min-w-0">
          <h1 className="font-semibold" style={{ fontSize: NB_TEXT.title }}>Insights dashboards: switches</h1>
          <p className="mt-1" style={{ fontSize: NB_TEXT.body, color: NB.muted }}>
            Off hides the dashboard and its data. No data is deleted. Changes are audited.
          </p>
          <p className="mt-1" style={{ fontSize: NB_TEXT.body, color: NB.muted }}>
            Only a Super Admin can see this page and change a switch. Every change needs a reason and takes effect at once.
          </p>
        </div>
      </header>

      <ul aria-label="Insights dashboard switches" aria-busy={loading} className="flex flex-col" style={{ gap: NB_GAP }}>
        {ORDERED.map((entry) => {
          const row = rows?.find((r) => r.key === entry.key);
          const name = `${entry.number} ${entry.label}`;
          return (
            <li
              key={entry.key}
              data-switch-row={entry.key}
              className="grid grid-cols-1 items-start gap-3 p-4 [@container(min-width:760px)]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto_minmax(0,1.4fr)] [@container(min-width:760px)]:items-center"
              style={cardBoxStyle(false)}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <IconSquare icon={entry.icon} size={32} />
                <span className="font-semibold" style={{ fontSize: NB_TEXT.kpiLabel }}>
                  <DashboardNumber number={entry.number} style={{ color: NB.muted }} /> {entry.label}
                </span>
              </div>
              <Cell label="Who can open it when on">
                {loading ? <Placeholder /> : readersInWords(row?.readers ?? []).map((w) => <span key={w} className="block">{w}</span>)}
              </Cell>
              <div className="flex items-center gap-3">
                {loading ? (
                  <Placeholder />
                ) : (
                  <>
                    <span data-switch-state className="inline-block min-w-[2.5rem] font-semibold" style={{ fontSize: NB_TEXT.body, color: row?.on ? NB.brand : NB.muted }}>
                      {row?.on ? 'On' : 'Off'}
                    </span>
                    <Switch on={Boolean(row?.on)} label={`${name}: ${row?.on ? 'on' : 'off'}`} onClick={() => row && setPending({ row, name, enabled: !row.on })} />
                  </>
                )}
              </div>
              <Cell label="Last changed">
                {loading ? <Placeholder /> : <LastChange row={row} />}
              </Cell>
            </li>
          );
        })}
      </ul>

      {pending && <ConfirmDialog pending={pending} onClose={() => setPending(null)} />}
    </div>
  );
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0" style={{ fontSize: NB_TEXT.body }}>
      <span className="block font-semibold uppercase tracking-wide" style={{ fontSize: NB_TEXT.min, color: NB.muted }}>{label}</span>
      <div className="mt-0.5 break-words">{children}</div>
    </div>
  );
}

function Placeholder() {
  return <span className="block h-4 w-32 animate-pulse rounded" style={{ background: NB.track }} />;
}

function LastChange({ row }: { row: SwitchRow | undefined }) {
  const change = row?.lastChange;
  if (!change) return <span style={{ color: NB.muted }}>Never changed (default Off)</span>;
  return (
    <>
      <span className="block">
        {change.byName ?? 'Unknown user'}, {formatCompanyDate(new Date(change.at), 'd MMM yyyy, HH:mm')}
      </span>
      {change.reason && <span className="block" style={{ color: NB.muted }}>Reason: {change.reason}</span>}
    </>
  );
}

function Switch({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onClick}
      className="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      style={{ background: on ? NB.brand : NB.silver, outlineColor: NB.brand }}
    >
      <span
        aria-hidden="true"
        className="inline-block h-5 w-5 rounded-full transition-transform"
        style={{ background: NB.card, transform: on ? 'translateX(22px)' : 'translateX(2px)' }}
      />
    </button>
  );
}

function ConfirmDialog({ pending, onClose }: { pending: Pending; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const titleId = useId();
  const reasonId = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const trimmed = reason.trim();
  const valid = trimmed.length >= REASON_MIN && trimmed.length <= REASON_MAX;
  const save = useMutation({
    mutationFn: () => switchesApi.set(pending.row.key, pending.enabled, trimmed),
    onSuccess: (view) => {
      queryClient.setQueryData(switchesKey, view);
      void queryClient.invalidateQueries({ queryKey: insightsKeys.availability });
      onClose();
    },
  });

  useEffect(() => {
    textRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !save.isPending) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, save.isPending]);

  const readers = readersInWords(pending.row.readers);
  const error = save.error as { message?: string } | null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div aria-hidden="true" className="absolute inset-0" style={{ background: NB.panel, opacity: 0.45 }} />
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="relative w-full max-w-[480px] p-5" style={cardBoxStyle(false)}>
        <h2 id={titleId} className="font-semibold" style={{ fontSize: NB_TEXT.chartTitle }}>
          Turn {pending.name} {pending.enabled ? 'on' : 'off'}?
        </h2>
        {pending.enabled ? (
          <div className="mt-2" style={{ fontSize: NB_TEXT.body }}>
            <p>These people will be able to open it and see its data:</p>
            <ul className="mt-1 list-disc pl-5">
              {readers.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </div>
        ) : (
          <p className="mt-2" style={{ fontSize: NB_TEXT.body }}>
            The dashboard and its data will be hidden from everyone at once. No data is deleted.
          </p>
        )}
        <label htmlFor={reasonId} className="mt-4 block font-semibold" style={{ fontSize: NB_TEXT.body }}>
          Reason (required, {REASON_MIN}–{REASON_MAX} characters)
        </label>
        <textarea
          id={reasonId}
          ref={textRef}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={REASON_MAX + 50}
          rows={3}
          className="mt-1 w-full rounded-[10px] border p-2"
          style={{ fontSize: NB_TEXT.body, borderColor: NB.cardBorder, color: NB.text, background: NB.card }}
        />
        <p className="mt-1" style={{ fontSize: NB_TEXT.min, color: valid || !trimmed ? NB.muted : NB.alert }}>
          {trimmed.length} of {REASON_MAX} characters{trimmed.length > 0 && trimmed.length < REASON_MIN ? `; at least ${REASON_MIN}` : ''}
        </p>
        {error && (
          <p role="alert" className="mt-2" style={{ fontSize: NB_TEXT.body, color: NB.alert }}>
            {error.message ?? 'The change was not saved.'}
          </p>
        )}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={save.isPending}
            className="inline-flex h-9 items-center rounded-full border px-4 font-semibold"
            style={{ fontSize: NB_TEXT.body, borderColor: NB.cardBorder, color: NB.text, background: NB.card }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => save.mutate()}
            disabled={!valid || save.isPending}
            className="inline-flex h-9 items-center rounded-full px-4 font-semibold disabled:opacity-50"
            style={{ fontSize: NB_TEXT.body, background: NB.brand, color: NB.onBrand }}
          >
            {save.isPending ? 'Saving…' : pending.enabled ? 'Turn on' : 'Turn off'}
          </button>
        </div>
      </div>
    </div>
  );
}
