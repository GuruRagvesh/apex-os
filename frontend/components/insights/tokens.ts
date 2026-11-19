// Colours for the insights pages, as CSS variables from app/globals.css.
// Light and dark values come from the theme (html[data-theme]); nothing here
// is a raw colour. Recharts accepts these strings as SVG fill/stroke.

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'accent';

export const TONE: Record<Tone, { fill: string; bg: string; text: string }> = {
  success: { fill: 'var(--success-fill)', bg: 'var(--success-bg)', text: 'var(--success-text)' },
  warning: { fill: 'var(--warning-fill)', bg: 'var(--warning-bg)', text: 'var(--warning-text)' },
  danger: { fill: 'var(--danger-fill)', bg: 'var(--danger-bg)', text: 'var(--danger-text)' },
  info: { fill: 'var(--info-fill)', bg: 'var(--info-bg)', text: 'var(--info-text)' },
  neutral: { fill: 'var(--neutral-fill)', bg: 'var(--neutral-bg)', text: 'var(--neutral-text)' },
  accent: { fill: 'var(--accent)', bg: 'var(--accent-subtle)', text: 'var(--accent-text)' },
};

export const INK = {
  primary: 'var(--text-primary)',
  secondary: 'var(--text-secondary)',
  tertiary: 'var(--text-tertiary)',
  grid: 'var(--border-primary)',
  surface: 'var(--surface-card)',
  elevated: 'var(--surface-elevated)',
  sunken: 'var(--surface-sunken)',
  border: 'var(--border-primary)',
};
