// Night Blue theme tokens: the ONLY place a colour, the hero gradient or the
// alert shadow is written. Every insights component reads them from here;
// scripts/frontend/verify-insights-night-blue.mjs fails on a hex colour
// anywhere else under components/insights.
//
// The insights pages always render on the light Night Blue surface, whatever
// the app theme, as the approved design shows.

export const NB = {
  /** Darkest panel; first stop of the hero gradient. */
  panel: '#0A1228',
  /** Brand: selected item, icon squares, chart-title markers. */
  brand: '#2447B8',
  accent: '#22C3B6',
  pageBg: '#FAFAF6',
  card: '#FFFFFF',
  cardBorder: '#E6E6E0',
  text: '#0C0F0E',
  muted: '#5B625E',
  /** Bar track and chart grid lines. */
  track: '#EEF1EF',
  /** Needs attention. */
  alert: '#E5484D',
  /** Thin line under the hero and panel edges. */
  silver: '#C4CAD0',
  /** Text and icons on the brand colour and on the hero. */
  onBrand: '#FFFFFF',
  /** Filter controls sitting on the hero gradient. */
  heroControl: 'rgba(255,255,255,0.12)',
  heroControlBorder: 'rgba(255,255,255,0.32)',
  heroControlDisabled: 'rgba(255,255,255,0.06)',
} as const;

/** Chart series colours, used strictly in this order. */
export const NB_SERIES = ['#0A1F5C', '#2447B8', '#22C3B6', '#7FA3F0', '#A7E8E1', '#D5D9E2'] as const;

export function seriesColour(index: number): string {
  return NB_SERIES[index % NB_SERIES.length];
}

/** The one gradient on the page: the hero banner, left to right. */
export const NB_HERO_GRADIENT = 'linear-gradient(90deg, #0A1228 0%, #16307A 38%, #2447B8 70%, #22C3B6 100%)';

/** The whole box of a flagged KPI or chart. */
export const NB_ALERT_SHADOW = '0 0 0 4px rgba(229,72,77,.22), 0 0 26px 2px rgba(229,72,77,.7)';

export const NB_RADIUS = 16;
/** Gap between cards and rows. */
export const NB_GAP = 12;

/**
 * Type sizes in px. Nothing on an insights page is smaller than `min`, with one
 * exception: a department axis label whose single word does not fit its column may
 * shrink to `axisFloor` before it is broken inside the word (owner's instruction;
 * wrapCategoryLabel only).
 */
/** Digits for dashboard numbers: the app font's zero is slashed; Arial's is plain. */
export const NB_DIGITS_FONT = 'Arial, Helvetica, sans-serif';

export const NB_TEXT = {
  min: 11.5,
  axisFloor: 10,
  axis: 12,
  body: 13,
  kpiSub: 12.5,
  kpiLabel: 14.5,
  chartTitle: 15.5,
  title: 22,
  kpiNumber: 29,
} as const;

/** Fixed chart-card height so the cards in a row line up. */
export const NB_CHART_CARD_HEIGHT = 340;
export const NB_CHART_BODY_HEIGHT = 250;
