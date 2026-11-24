// Text fitting for the Night Blue charts and KPI numbers: pure functions, no React.
//
// SVG text cannot wrap or shrink by itself, so the kit estimates text widths from
// the font size and lays labels out before drawing them. Estimates lean wide
// (a label is given a little more room than it needs) so nothing is cut or overlaps.
//
//   textWidth            estimated width of a line of text, in px
//   kpiValueFontSize     CSS font-size that keeps a KPI number on one line inside its card
//   fitFontSize          the same for any text and room (the donut's centre number)
//   valueAxisWidth       width of a numeric axis that fits its longest tick
//   wrapCategoryLabel    a category label broken between words to fit a width, shrunk to 10px
//                        before any word is split (never dropped)
//   placeScatterLabels   one label per dot where it fits without touching another label,
//                        a dot or the edge; dots without room keep their tooltip

/** Average advance of a character, in em, for the app's sans-serif at 400-700 weight. */
function charEm(ch: string): number {
  if (/[0-9]/.test(ch)) return 0.6;
  if (/[il.,:;'|!]/.test(ch) || ch === ' ') return 0.3;
  if (/[mwMW%@₹]/.test(ch)) return 0.92;
  if (/[A-Z]/.test(ch)) return 0.7;
  return 0.58;
}

export function textWidth(text: string, fontSize: number): number {
  let em = 0;
  for (const ch of text) em += charEm(ch);
  return em * fontSize;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

/**
 * Width of a line of regular-weight text in the page's font, measured with a canvas
 * (3% spare); the estimate (textWidth) where there is no document (server render).
 */
export function measuredTextWidth(text: string, fontSize: number): number {
  if (typeof document === 'undefined') return textWidth(text, fontSize);
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return textWidth(text, fontSize);
  // The insights font (plain-zero digits + app font, set on the insights root), as the labels are drawn.
  const root = document.querySelector('[data-nb="insights-root"]') ?? document.body;
  measureCtx.font = `400 ${fontSize}px ${getComputedStyle(root).fontFamily}`;
  return measureCtx.measureText(text).width * 1.03;
}

/**
 * The KPI number's font size: the kit's 29px, made smaller (down to 16px) when the
 * number would not fit the card's width on one line. `100cqi` is the card's content
 * width (the card is an inline-size container).
 */
export function kpiValueFontSize(value: string, maxPx: number, minPx = 16): string {
  return fitFontSize(value, '100cqi', maxPx, minPx);
}

/**
 * CSS font-size that fits `text` on one line into `room` (a CSS length, usually in
 * container units), between minPx and maxPx. Bold tabular figures run a little wider
 * than the estimate, so 12% is kept spare.
 */
export function fitFontSize(text: string, room: string, maxPx: number, minPx: number): string {
  const em = Math.max(1, textWidth(text, 1) * 1.12);
  return `clamp(${minPx}px, calc(${room} / ${em.toFixed(2)}), ${maxPx}px)`;
}

/** Width for a numeric axis: room for its longest tick label, its tick margin and a little air. */
export function valueAxisWidth(values: number[], format: (v: number) => string, fontSize: number): number {
  const finite = values.filter((v) => Number.isFinite(v));
  const max = finite.length ? Math.max(0, ...finite) : 0;
  const min = finite.length ? Math.min(0, ...finite) : 0;
  // Ticks run past the data to a round number; allow one more digit's worth.
  const candidates = [max, min, max * 1.25, niceCeil(max)].map((v) => format(v));
  const longest = Math.max(...candidates.map((t) => textWidth(t, fontSize)));
  return Math.ceil(Math.min(96, Math.max(28, longest + 12)));
}

function niceCeil(v: number): number {
  if (v <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / p) * p;
}

export interface WrappedLabel {
  lines: string[];
  fontSize: number;
}

/**
 * Lay a category label out in lines no wider than `maxWidth`, keeping every label:
 *   1. break only between words, at `fontSize`;
 *   2. if one word is still too wide, shrink THIS label in 0.5px steps down to
 *      `floor` (10px), still breaking only between words;
 *   3. only if a word does not fit even at `floor`, split it with a hyphen (at `floor`).
 */
export function wrapCategoryLabel(label: string, maxWidth: number, fontSize: number, floor: number): WrappedLabel {
  const words = label.split(/\s+/).filter(Boolean);
  for (let size = fontSize; size >= floor; size -= 0.5) {
    if (words.every((w) => measuredTextWidth(w, size) <= maxWidth)) return { lines: breakLines(label, maxWidth, size), fontSize: size };
  }
  return { lines: breakLines(label, maxWidth, floor), fontSize: floor };
}

/** Column width (px) below which category labels are drawn upright instead of wrapped across. */
export const UPRIGHT_LABEL_BELOW = 40;
/** Longest an upright label runs (px) before it shrinks, then breaks onto a second upright line. */
export const UPRIGHT_LABEL_MAX = 120;

/**
 * A category label drawn upright (rotated to read bottom to top), for columns too
 * narrow for any word across (13 departments on a phone): one line at `fontSize`,
 * shrunk in 0.5px steps down to `floor` to stay within `maxLength`; only then broken
 * between words into lines no longer than `maxLength` (at `floor`).
 */
export function uprightCategoryLabel(label: string, maxLength: number, fontSize: number, floor: number): WrappedLabel {
  for (let size = fontSize; size >= floor; size -= 0.5) {
    if (measuredTextWidth(label, size) <= maxLength) return { lines: [label], fontSize: size };
  }
  return { lines: breakLines(label, maxLength, floor), fontSize: floor };
}

/** Greedy line breaking between words; a word longer than a line is split with a hyphen. */
function breakLines(label: string, maxWidth: number, fontSize: number): string[] {
  const width = Math.max(maxWidth, fontSize * 2);
  const lines: string[] = [];
  let line = '';
  const push = (word: string) => {
    const joined = line ? `${line} ${word}` : word;
    if (measuredTextWidth(joined, fontSize) <= width) {
      line = joined;
      return;
    }
    if (line) lines.push(line);
    line = '';
    if (measuredTextWidth(word, fontSize) <= width) {
      line = word;
      return;
    }
    // A word longer than the line: split it, keeping a hyphen at each break.
    let part = '';
    for (const ch of word) {
      if (part && measuredTextWidth(`${part}${ch}-`, fontSize) > width) {
        lines.push(`${part}-`);
        part = '';
      }
      part += ch;
    }
    line = part;
  };
  for (const word of label.split(/\s+/).filter(Boolean)) push(word);
  if (line) lines.push(line);
  return lines.length ? lines : [label];
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ScatterDot {
  cx: number;
  cy: number;
  label: string;
}

export interface PlacedLabel {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
}

const intersects = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const inside = (a: Box, b: Box) => a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;

/**
 * Label each dot where the label fits: above, below, right or left of the dot, inside
 * `bounds`, clear of every dot and of labels already placed. A dot with no free spot
 * gets null (no label; its tooltip and the chart's table still name it).
 * `y` is the text baseline.
 */
export function placeScatterLabels(dots: ScatterDot[], bounds: Box, fontSize: number, dotRadius: number): Array<PlacedLabel | null> {
  const gap = 3;
  const h = fontSize * 1.2;
  const dotBoxes: Box[] = dots.map((d) => ({ left: d.cx - dotRadius, right: d.cx + dotRadius, top: d.cy - dotRadius, bottom: d.cy + dotRadius }));
  const placed: Box[] = [];
  return dots.map((d) => {
    const w = textWidth(d.label, fontSize) + 2;
    const r = dotRadius + gap;
    const candidates: Array<{ box: Box; at: PlacedLabel }> = [
      { box: { left: d.cx - w / 2, right: d.cx + w / 2, top: d.cy - r - h, bottom: d.cy - r }, at: { x: d.cx, y: d.cy - r - h * 0.25, anchor: 'middle' } },
      { box: { left: d.cx - w / 2, right: d.cx + w / 2, top: d.cy + r, bottom: d.cy + r + h }, at: { x: d.cx, y: d.cy + r + h * 0.75, anchor: 'middle' } },
      { box: { left: d.cx + r, right: d.cx + r + w, top: d.cy - h / 2, bottom: d.cy + h / 2 }, at: { x: d.cx + r, y: d.cy + h * 0.25, anchor: 'start' } },
      { box: { left: d.cx - r - w, right: d.cx - r, top: d.cy - h / 2, bottom: d.cy + h / 2 }, at: { x: d.cx - r, y: d.cy + h * 0.25, anchor: 'end' } },
      { box: { left: d.cx - w + dotRadius, right: d.cx + dotRadius, top: d.cy - r - h, bottom: d.cy - r }, at: { x: d.cx + dotRadius, y: d.cy - r - h * 0.25, anchor: 'end' } },
      { box: { left: d.cx - dotRadius, right: d.cx - dotRadius + w, top: d.cy - r - h, bottom: d.cy - r }, at: { x: d.cx - dotRadius, y: d.cy - r - h * 0.25, anchor: 'start' } },
    ];
    const fit = candidates.find((c) => inside(c.box, bounds) && !placed.some((p) => intersects(p, c.box)) && !dotBoxes.some((b) => intersects(b, c.box)));
    if (!fit) return null;
    placed.push(fit.box);
    return fit.at;
  });
}
