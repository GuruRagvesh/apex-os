// One palette per home page theme. Components never name a colour directly:
// they use C (or a --apx-* variable in CSS), and LandingThemeRoot sets those
// variables from the active palette, so switching theme touches nothing else.
// Blue follows DESIGN.md, green follows DESIGN-GREEN.md.

export type LandingTheme = 'blue' | 'green';
export const DEFAULT_LANDING_THEME: LandingTheme = 'green'; // Green is the app's default theme (owner, 17 Dec 2026).

type Palette = {
  brand: string; brandMid: string; brandDark: string; brandHover: string; brandBright: string;
  /** Space-separated RGB channels, for translucent versions of brand, glow and accent. */
  brandRgb: string; glowRgb: string; accentRgb: string;
  accent: string;
  /** Where the gradient of the A logo starts. */
  mark: string;
  /** The darkest shades as RGB channels, for the veils over photos, behind windows and under white text. */
  inkRgb: string; shadeRgb: string;
  /** The filled panels that carry white and tinted text. */
  panelFrom: string; panelTo: string;
  /** The closing panel: the app's banner gradient the other way round, light at the top left to dark at the bottom right. */
  closing: string;
  ink: string; inkSoft: string;
  onBrandSoft: string;
  /** The page itself: off-white with a trace of the brand colour. */
  page: string;
  /** Everything that sits in front of the page: card, sub-panel in a card, input, border. */
  surface: string; wash: string; field: string; line: string;
  /** Button glass: resting and selected. */
  glass: string; glassOn: string;
  card: string; cardEdge: string; cardOn: string; cardOnDeep: string; cardOnLine: string;
  avatarBg: string; plateLine: string;
  barTop: string; bar: string; present: string;
};

export const PALETTES: Record<LandingTheme, Palette> = {
  blue: {
    brand: '#18468B', brandMid: '#2A5FB0', brandDark: '#0A1B42', brandHover: '#000B2B', brandBright: '#5B9BE0',
    brandRgb: '24 70 139', glowRgb: '91 155 224', accentRgb: '46 127 196',
    accent: '#2A6DB8', mark: '#6161FF', inkRgb: '10 27 66', shadeRgb: '6 18 46',
    panelFrom: '#1E5AB0', panelTo: '#18468B',
    closing: 'linear-gradient(160deg, #A9E5E3 0%, #7CC0DC 42%, #2E7FC4 55%, #2A4DB0 74%, #142A73 100%)',
    ink: '#0A1B42', inkSoft: '#475569',
    onBrandSoft: '#CFE3FA',
    page: '#F5F8FD',
    surface: '#E8F0FD', wash: '#DBE7F9', field: '#F7FAFF', line: '#B5C9E9', glass: '#E0EBFC', glassOn: '#CDDFF8',
    card: '#EAF3FF', cardEdge: '#BCD7F6', cardOn: '#1E4FA0', cardOnDeep: '#143A78', cardOnLine: '#A5CBF5',
    avatarBg: '#0A1B42', plateLine: '#4A78BE',
    barTop: '#C3DBF5', bar: '#92BBE8', present: '#18468B',
  },
  green: {
    // A shade darker than the app's #0B7A58, so it still reads (4.5:1) as text on the green tints.
    brand: '#096B4D', brandMid: '#0E8F68', brandDark: '#054A37', brandHover: '#054A37', brandBright: '#3FB58C',
    brandRgb: '9 107 77', glowRgb: '63 181 140', accentRgb: '44 156 120',
    accent: '#2C9C78', mark: '#3FB58C', inkRgb: '5 44 33', shadeRgb: '3 28 21',
    panelFrom: '#0A6B4E', panelTo: '#054A37',
    closing: 'linear-gradient(160deg, #BFF0DC 0%, #7FD3B2 42%, #0E8F68 55%, #0A6B4E 74%, #053F30 100%)',
    ink: '#0C0F0E', inkSoft: '#565E5A',
    onBrandSoft: '#BFF0DC',
    page: '#F5FAF7',
    surface: '#E4F4EC', wash: '#D8EDE2', field: '#F6FBF8', line: '#AED3C2', glass: '#DFF2E8', glassOn: '#CDE8DB',
    card: '#EAF7F0', cardEdge: '#DDF2E8', cardOn: '#0A6B4E', cardOnDeep: '#054A37', cardOnLine: '#8FE3C2',
    avatarBg: '#063024', plateLine: '#2C9C78',
    barTop: '#C6EBDA', bar: '#8CCFB3', present: '#096B4D',
  },
};

const varName = (key: string) => `--apx-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/** The CSS variables for a theme, for the style of the landing root. */
export function themeVars(theme: LandingTheme): Record<string, string> {
  return Object.fromEntries(Object.entries(PALETTES[theme]).map(([k, v]) => [varName(k), v]));
}

const themed = Object.fromEntries(
  Object.keys(PALETTES.blue).map((k) => [k, `var(${varName(k)})`]),
) as Record<keyof Palette, string>;

const alpha = (key: 'brandRgb' | 'glowRgb' | 'accentRgb') => (a: number) => `rgb(${themed[key]} / ${a})`;
export const brandA = alpha('brandRgb');
export const glowA = alpha('glowRgb');
export const accentA = alpha('accentRgb');
/** Any colour (including a themed one) at pct% strength. */
export const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

export const C = {
  ...themed,
  cardShadow: `0 1px 2px ${brandA(0.06)}, 0 16px 40px -16px ${brandA(0.24)}`,
  brandSoft: brandA(0.06),
  brandBorder: brandA(0.25),
  divider: brandA(0.12),
  white: '#FFFFFF',
  onDark: '#FFFFFF',
  orange: '#F28C28',
  red: '#C4283F',
  yellow: '#F1B62B',
} as const;

/** Pastel tiles, badges and statuses with text that reads on them. Same in both themes. */
export const ACCENT = {
  blue: { bg: '#E2EDFC', fg: '#18468B' },
  purple: { bg: '#ECE8FB', fg: '#54449A' },
  red: { bg: '#FDE7E8', fg: '#A52F3F' },
  green: { bg: '#E1F3E9', fg: '#22643F' },
  yellow: { bg: '#FCF2CF', fg: '#735500' },
  orange: { bg: '#FEEAD8', fg: '#93470F' },
} as const;

/**
 * The one page container: the header, every section and the footer share its edges.
 * Side margin: 16px phone, 24px tablet, 48px from 1024, 64px from 1280, 145px from 1440.
 */
export const WRAP = 'mx-auto w-full max-w-[1920px] px-4 sm:px-6 lg:px-12 xl:px-16 min-[1440px]:px-[145px]';
export const SECTION = 'scroll-mt-16 py-16 sm:py-24';
