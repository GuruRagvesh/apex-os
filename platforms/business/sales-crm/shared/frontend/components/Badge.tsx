// Night Blue badges: every tone reads the CRM's scoped tokens (so light and dark both work) and every badge shows its
// value as text. The only status colour is alert red, kept for genuinely urgent states (High priority, danger).
type Tone = { bg: string; text: string; border: string };

const NEUTRAL: Tone = { bg: 'var(--color-surface-muted)', text: 'var(--color-text-secondary)', border: 'var(--color-border)' };
const QUIET: Tone = { bg: 'var(--color-surface-muted)', text: 'var(--color-text-muted)', border: 'var(--color-border)' };
const BLUE: Tone = { bg: 'var(--nb-brand-soft)', text: 'var(--color-primary)', border: 'var(--nb-brand-soft-line)' };
const SOLID: Tone = { bg: 'var(--nb-brand)', text: 'var(--nb-on-brand)', border: 'var(--nb-brand)' };
const NAVY: Tone = { bg: 'var(--color-warning-soft)', text: 'var(--color-warning)', border: 'var(--color-border-strong)' };
const ALERT: Tone = { bg: 'var(--nb-alert-soft)', text: 'var(--nb-alert-ink)', border: 'var(--nb-alert)' };

function style(c: Tone) {
  return { backgroundColor: c.bg, color: c.text, border: `1px solid ${c.border}` };
}

const PRIORITY_COLORS: Record<string, Tone> = {
  High: ALERT,
  Medium: BLUE,
  Low: NEUTRAL,
};

export function PriorityBadge({ priority }: { priority: string }) {
  const c = PRIORITY_COLORS[priority] ?? NEUTRAL;
  return (
    <span
      className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap"
      style={style(c)}
    >
      {priority}
    </span>
  );
}

const STAGE_COLOR_BUCKETS: { test: (s: string) => boolean; tone: Tone }[] = [
  { test: (s) => s === 'Closed' || s === 'Invalid', tone: QUIET },
  { test: (s) => s === 'Hold' || s === 'Cold', tone: NEUTRAL },
  { test: (s) => s.startsWith('Level 5') || s.startsWith('Level 6'), tone: SOLID },
  { test: (s) => s.startsWith('Level 3') || s.startsWith('Level 4'), tone: BLUE },
  { test: () => true, tone: NAVY },
];

export function StageBadge({ stage }: { stage: string }) {
  const c = STAGE_COLOR_BUCKETS.find((b) => b.test(stage))!.tone;
  return (
    <span
      className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap"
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
      className="text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap"
      style={style(c)}
    >
      {children}
    </span>
  );
}
