// How People numbers are written. A missing value is "—", never 0.
export const DASH = '—';
/** In place of an average, share or breakdown the server withheld (a group under 5 people). */
export const TOO_FEW = 'Too few people to show';

export const num = (n: number | null | undefined) => (n == null ? DASH : n.toLocaleString('en-IN'));
export const pct = (share: number | null | undefined, digits = 0) => (share == null ? DASH : `${(share * 100).toFixed(digits)}%`);
export const years = (y: number | null | undefined) => (y == null ? DASH : `${y.toFixed(1)} yrs`);
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

/** Heatmap shade (0–4) for leavers in a month, from the busiest month shown. */
export function heatLevel(left: number | null, max: number): number {
  if (left == null) return -1;
  if (left === 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((left / max) * 4)));
}

export const MIX_ORDER = ['FULL_TIME', 'PROBATION', 'INTERN', 'SERVING_NOTICE', 'OTHER'] as const;
export const MIX_LABEL: Record<(typeof MIX_ORDER)[number], string> = {
  FULL_TIME: 'Full time',
  PROBATION: 'Probation',
  INTERN: 'Intern',
  SERVING_NOTICE: 'Serving notice',
  OTHER: 'Other',
};
export const MIX_COLOUR: Record<(typeof MIX_ORDER)[number], string> = {
  FULL_TIME: '#054A37',
  PROBATION: '#0F8A63',
  INTERN: '#57C39B',
  SERVING_NOTICE: '#3A3F3C',
  OTHER: '#A9DCC6',
};

export const GENDER_ORDER = ['men', 'women', 'nonBinary', 'preferNotToSay', 'notRecorded'] as const;
export const GENDER_LABEL: Record<(typeof GENDER_ORDER)[number], string> = {
  men: 'Men',
  women: 'Women',
  nonBinary: 'Non-binary',
  preferNotToSay: 'Prefer not to say',
  notRecorded: 'Not recorded',
};
export const GENDER_COLOUR: Record<(typeof GENDER_ORDER)[number], string> = {
  men: '#054A37',
  women: '#57C39B',
  nonBinary: '#D4D9D6',
  preferNotToSay: '#A9DCC6',
  notRecorded: '#3A3F3C',
};

export const HEAT_SHADES = ['#F1F4F2', '#BFE2D2', '#3FB58C', '#0B7A58', '#054A37'];
