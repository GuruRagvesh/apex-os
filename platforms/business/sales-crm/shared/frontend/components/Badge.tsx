// Night Blue badges: every tone reads the CRM's scoped tokens (so light and dark both work) and every badge shows its
// value as text. The only status colour is alert red, kept for genuinely urgent states (High priority, danger).
type Tone = { bg: string; text: string; border: string };

const NEUTRAL: Tone = { bg: 'var(--color-surface-muted)', text: 'var(--color-text-secondary)', border: 'var(--color-border)' };
const QUIET: Tone = { bg: 'var(--color-surface-muted)', text: 'var(--color-text-muted)', border: 'var(--color-border)' };
const BLUE: Tone = { bg: 'var(--nb-brand-soft)', text: 'var(--color-primary)', border: 'var(--nb-brand-soft-line)' };
const NAVY: Tone = { bg: 'var(--color-warning-soft)', text: 'var(--color-warning)', border: 'var(--color-border-strong)' };
const ALERT: Tone = { bg: 'var(--nb-alert-soft)', text: 'var(--nb-alert-ink)', border: 'var(--nb-alert)' };

// Stage and priority colours are data, not brand: they read the pinned --crm-stage-* / --crm-priority-* tokens (tokens.module.css), which
// equal the values above in Night Blue light and dark and stay Night Blue under TechnoEdge Green (Medium stays blue). Each fallback is the
// token the badge read before, for a render outside the CRM root.
const STAGE_BLUE: Tone = { bg: 'var(--crm-stage-blue-bg, var(--nb-brand-soft))', text: 'var(--crm-stage-blue-text, var(--color-primary))', border: 'var(--crm-stage-blue-line, var(--nb-brand-soft-line))' };
const STAGE_SOLID: Tone = { bg: 'var(--crm-stage-solid-bg, var(--nb-brand))', text: 'var(--crm-stage-solid-text, var(--nb-on-brand))', border: 'var(--crm-stage-solid-bg, var(--nb-brand))' };
const STAGE_NAVY: Tone = { bg: 'var(--crm-stage-navy-bg, var(--color-warning-soft))', text: 'var(--crm-stage-navy-text, var(--color-warning))', border: 'var(--crm-stage-navy-line, var(--color-border-strong))' };
const PRIORITY_MEDIUM: Tone = { bg: 'var(--crm-priority-medium-bg, var(--nb-brand-soft))', text: 'var(--crm-priority-medium-text, var(--color-primary))', border: 'var(--crm-priority-medium-line, var(--nb-brand-soft-line))' };
const PRIORITY_HIGH: Tone = { bg: 'var(--crm-priority-high-bg, var(--nb-alert-soft))', text: 'var(--crm-priority-high-text, var(--nb-alert-ink))', border: 'var(--crm-priority-high-line, var(--nb-alert))' };

/** 11px in Night Blue; 12px (the spec's minimum) under TechnoEdge Green. */
const BADGE_TEXT = 'text-[length:var(--crm-fs-12, 12px)]';

function style(c: Tone) {
  return { backgroundColor: c.bg, color: c.text, border: `1px solid ${c.border}` };
}

const PRIORITY_COLORS: Record<string, Tone> = {
  High: PRIORITY_HIGH,
  Medium: PRIORITY_MEDIUM,
  Low: NEUTRAL,
};

export function PriorityBadge({ priority }: { priority: string }) {
  const c = PRIORITY_COLORS[priority] ?? NEUTRAL;
  return (
    <span
      className={`${BADGE_TEXT} font-semibold px-2 py-0.5 rounded-full whitespace-nowrap`}
      style={style(c)}
    >
      {priority}
    </span>
  );
}

const STAGE_COLOR_BUCKETS: { test: (s: string) => boolean; tone: Tone }[] = [
  { test: (s) => s === 'Closed' || s === 'Invalid', tone: QUIET },
  { test: (s) => s === 'Hold' || s === 'Cold', tone: NEUTRAL },
  { test: (s) => s.startsWith('Level 5') || s.startsWith('Level 6'), tone: STAGE_SOLID },
  { test: (s) => s.startsWith('Level 3') || s.startsWith('Level 4'), tone: STAGE_BLUE },
  { test: () => true, tone: STAGE_NAVY },
];

export function StageBadge({ stage }: { stage: string }) {
  const c = STAGE_COLOR_BUCKETS.find((b) => b.test(stage))!.tone;
  return (
    <span
      className={`${BADGE_TEXT} font-semibold px-2 py-0.5 rounded-full whitespace-nowrap`}
      style={style(c)}
    >
      {stage}
    </span>
  );
}

export function PlainBadge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'primary' | 'success' | 'warning' | 'danger' }) {
  const toneMap: Record<string, Tone> = {
    neutral: NEUTRAL,
    primary: BLUE,
    success: BLUE,
    warning: NAVY,
    danger: ALERT,
  };
  const c = toneMap[tone];
  return (
    <span
      className={`${BADGE_TEXT} font-semibold px-2 py-0.5 rounded-full whitespace-nowrap`}
      style={style(c)}
    >
      {children}
    </span>
  );
}
