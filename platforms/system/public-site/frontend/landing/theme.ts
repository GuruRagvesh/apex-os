// One palette per home page theme. Components never name a colour directly:
// they use C (or a --apx-* variable in CSS), and LandingThemeRoot sets those
// variables from the active palette, so switching theme touches nothing else.
// Blue follows DESIGN.md, green follows DESIGN-GREEN.md. Dark (black, greens, silver) exists for the
// home page only: the app inside has no dark theme. Its light burst, glows and metal are at the end
// of landing.module.css.

export const LANDING_THEMES = ['blue', 'green', 'dark'] as const;
export type LandingTheme = (typeof LANDING_THEMES)[number];
export const isLandingTheme = (value: unknown): value is LandingTheme => LANDING_THEMES.includes(value as LandingTheme);
export const DEFAULT_LANDING_THEME: LandingTheme = 'green'; // Green is the app's default theme (owner, 17 Dec 2026).

type Tone = 'blue' | 'purple' | 'red' | 'green' | 'yellow' | 'orange';
type ToneVar = `${Tone}Bg` | `${Tone}Fg`;

/** What the two light themes share. */
const LIGHT = {
  paper: '#FFFFFF', raised: '#FFFFFF', onBrand: '#FFFFFF', edge: '#FFFFFF',
  fieldGlass: 'rgb(255 255 255 / 0.72)', fieldEdge: '#FFFFFF',
  rolePanel: 'linear-gradient(135deg, var(--apx-panel-from), var(--apx-panel-to))',
  facetLight: 'transparent', facetShade: 'transparent', facetEdge: 'transparent',
  lightEnd: 'var(--apx-brand-dark)',
  red: '#C4283F', late: '#964104', warn: '#7A4F00',
  blueBg: '#E2EDFC', blueFg: '#18468B',
  purpleBg: '#ECE8FB', purpleFg: '#54449A',
  redBg: '#FDE7E8', redFg: '#A52F3F',
  greenBg: '#E1F3E9', greenFg: '#22643F',
  yellowBg: '#FCF2CF', yellowFg: '#735500',
  orangeBg: '#FEEAD8', orangeFg: '#93470F',
} as const;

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
  /** The whitest surface (windows, menus, the back of a card), and a field or small card on it. */
  paper: string; raised: string;
  /** Text and icons on a solid brand fill. */
  onBrand: string;
  /** The bright edge of wheel cards and photos. */
  edge: string;
  /** A field on the glass form, and its border. */
  fieldGlass: string; fieldEdge: string;
  /** The words half of a role card. */
  rolePanel: string;
  /** The crystal faces on a wheel card: a light one, a shadow one and the edge between. Clear in the light themes. */
  facetLight: string; facetShade: string; facetEdge: string;
  /** The far end of the wheel's light. */
  lightEnd: string;
  /** Required marks, a late day, time running out. */
  red: string; late: string; warn: string;
} & Record<ToneVar, string>;

export const PALETTES: Record<LandingTheme, Palette> = {
  blue: {
    ...LIGHT,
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
    ...LIGHT,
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
  dark: {
    brand: '#A6F000', brandMid: '#7CF03A', brandDark: '#030504', brandHover: '#D4FF4F', brandBright: '#7CF03A',
    brandRgb: '166 240 0', glowRgb: '124 240 58', accentRgb: '63 207 58',
    accent: '#3FCF3A', mark: '#1FA347', inkRgb: '3 5 4', shadeRgb: '3 5 4',
    panelFrom: '#12782F', panelTo: '#06200E',
    closing: 'linear-gradient(118deg, transparent 58%, rgb(212 255 79 / 0.16) 58% 58.2%, transparent 58.2%), linear-gradient(152deg, rgb(63 207 58 / 0.2) 24%, transparent 24%), linear-gradient(28deg, rgb(3 5 4 / 0.55) 30%, transparent 30%), linear-gradient(160deg, #0F1311 0%, #0A4A1E 34%, #1FA347 56%, #12782F 70%, #06200E 88%, #030504 100%)',
    ink: '#F1F4F5', inkSoft: '#B5BFBA',
    onBrandSoft: '#E9F1EB',
    page: '#050706',
    surface: '#0F1311', wash: '#171C19', field: '#171C19', line: '#46504B', glass: '#232A26', glassOn: '#0A4A1E',
    card: '#171C19', cardEdge: '#232A26', cardOn: '#12782F', cardOnDeep: '#0A4A1E', cardOnLine: '#D4FF4F',
    avatarBg: '#06200E', plateLine: '#A6F000',
    barTop: '#1FA347', bar: '#12782F', present: '#7CF03A',
    paper: '#0F1311', raised: '#171C19', onBrand: '#06200E', edge: '#8E979E',
    fieldGlass: 'rgb(23 28 25 / 0.9)', fieldEdge: '#5C6560',
    // Faces of a crystal: light ones towards the top left, dark ones below, and a thin bright edge.
    rolePanel: 'linear-gradient(118deg, transparent 60%, rgb(212 255 79 / 0.3) 60% 60.5%, rgb(3 5 4 / 0.28) 60.5%), linear-gradient(152deg, rgb(63 207 58 / 0.34) 25%, transparent 25%), linear-gradient(28deg, rgb(3 5 4 / 0.55) 33%, transparent 33%), linear-gradient(200deg, #12782F 0%, #0A4A1E 60%, #06200E 100%)',
    facetLight: 'rgb(31 163 71 / 0.4)', facetShade: 'rgb(3 5 4 / 0.42)', facetEdge: 'rgb(241 244 245 / 0.5)',
    lightEnd: '#F1F4F5',
    red: '#F08089', late: '#F5A468', warn: '#F1C75B',
    blueBg: '#172A45', blueFg: '#9CC3FA',
    purpleBg: '#2A2343', purpleFg: '#C3B4F7',
    redBg: '#3D1B20', redFg: '#F08089',
    greenBg: '#0A3A1A', greenFg: '#7CF03A',
    yellowBg: '#3A2F0F', yellowFg: '#F1C75B',
    orangeBg: '#3D2612', orangeFg: '#F5A468',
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
  yellow: '#F1B62B',
} as const;

/** Pastel tiles, badges and statuses with text that reads on them. The same in both light themes. */
export const ACCENT = {
  blue: { bg: C.blueBg, fg: C.blueFg },
  purple: { bg: C.purpleBg, fg: C.purpleFg },
  red: { bg: C.redBg, fg: C.redFg },
  green: { bg: C.greenBg, fg: C.greenFg },
  yellow: { bg: C.yellowBg, fg: C.yellowFg },
  orange: { bg: C.orangeBg, fg: C.orangeFg },
} as const;

/**
 * The one page container: the header, every section and the footer share its edges.
 * Side margin: 16px phone, 24px tablet, 48px from 1024, 64px from 1280, 145px from 1440.
 */
export const WRAP = 'mx-auto w-full max-w-[1920px] px-4 sm:px-6 lg:px-12 xl:px-16 min-[1440px]:px-[145px]';
export const SECTION = 'scroll-mt-16 py-16 sm:py-24';
