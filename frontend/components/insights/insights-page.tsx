'use client';

import type { ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { PageHeader } from '@apex/shared-ui/components/page-header';
import { useActiveViewDepartmentName } from '@/components/layout/DefaultDepartment';
import { isNotAvailableError } from './insights-api';
import type { Audience, InsightsEnvelope } from './insights-types';
import { LoadFailed, NotAvailable, ProcessingOff, YouAreSeeing } from './insights-notes';

// ── Page frame ──────────────────────────────────────────────────────────────

/** Page title only: insights pages carry no subtitle. */
export function InsightsPageFrame({ title, children }: { title: string; /** @deprecated Not shown. */ description?: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 tabular-nums">
      <PageHeader title={title} />
      {children}
    </div>
  );
}

/** Controls on the left; who-you-are-seeing and as-of notes on the right. */
export function InsightsToolbar({ controls, notes }: { controls?: ReactNode; notes?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex flex-wrap items-center gap-4">{controls}</div>
      <div className="flex-1" />
      <div className="flex flex-wrap items-center gap-4">{notes}</div>
    </div>
  );
}

/** Six numbers: one row on desktop, wrapping on small screens. 16px gaps. */
export function TileRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-6">{children}</div>;
}

export function VisualGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">{children}</div>;
}

const SPAN = {
  full: 'lg:col-span-12',
  half: 'lg:col-span-6',
  wide: 'lg:col-span-8',
  narrow: 'lg:col-span-4',
} as const;

export function GridCell({ span, children }: { span: keyof typeof SPAN; children: ReactNode }) {
  return <div className={`min-w-0 ${SPAN[span]}`}>{children}</div>;
}

// ── Controls ────────────────────────────────────────────────────────────────

export interface SegmentOption<K extends string> {
  key: K;
  label: string;
}

export function SegmentTabs<K extends string>({ options, value, onChange, label }: { options: SegmentOption<K>[]; value: K; onChange: (key: K) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex gap-1 rounded-control bg-[var(--bg-tertiary)] p-1">
      {options.map((option) => {
        const active = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.key)}
            className={`h-8 rounded-control px-4 text-sm font-semibold transition-colors ${
              active
                ? 'bg-[var(--surface-card)] text-apex-text shadow-[var(--shadow-sm)]'
                : 'text-apex-muted hover:text-apex-text'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

const CONTROL =
  'h-9 rounded-control border border-[var(--border-secondary)] bg-[var(--surface-card)] px-3 text-sm font-semibold text-apex-text focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]';

export function PeriodField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm text-apex-muted">
      <span className="sr-only">{label}</span>
      {children}
    </label>
  );
}

export function DateInput({ value, max, onChange, label }: { value: string; max?: string; onChange: (value: string) => void; label: string }) {
  return (
    <PeriodField label={label}>
      <input type="date" className={CONTROL} value={value} max={max} onChange={(e) => e.target.value && onChange(e.target.value)} />
    </PeriodField>
  );
}

export function MonthInput({ value, max, onChange, label }: { value: string; max?: string; onChange: (value: string) => void; label: string }) {
  return (
    <PeriodField label={label}>
      <input type="month" className={CONTROL} value={value} max={max} onChange={(e) => e.target.value && onChange(e.target.value)} />
    </PeriodField>
  );
}

export function SelectInput({ value, options, onChange, label }: { value: string; options: Array<{ value: string; label: string }>; onChange: (value: string) => void; label: string }) {
  return (
    <PeriodField label={label}>
      <select className={CONTROL} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </PeriodField>
  );
}

// ── Query states ────────────────────────────────────────────────────────────

/** Chip for who is counted, with the admin's top-bar department name when one is picked. */
export function AudienceNote({ audience }: { audience: Audience | null | undefined }) {
  const departmentName = useActiveViewDepartmentName();
  return <YouAreSeeing audience={audience} departmentName={departmentName} />;
}

/**
 * Turns the page's one query into what to show:
 *  - 404 / 403 → "Not available yet";
 *  - any other failure → a retry panel;
 *  - data null (processing not official) → one sentence;
 *  - otherwise children, with data undefined while loading so the layout and
 *    each card's loading state show at normal height.
 */
export function InsightsQueryView<T>({
  query,
  children,
}: {
  query: UseQueryResult<InsightsEnvelope<T>>;
  children: (data: T | undefined, envelope: InsightsEnvelope<T> | undefined) => ReactNode;
}) {
  if (query.isError) {
    if (isNotAvailableError(query.error)) return <NotAvailable />;
    return <LoadFailed onRetry={() => void query.refetch()} />;
  }
  const envelope = query.data;
  if (envelope && envelope.data == null) return <ProcessingOff />;
  return <>{children(envelope?.data ?? undefined, envelope)}</>;
}
