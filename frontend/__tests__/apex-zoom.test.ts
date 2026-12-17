/** The 90% view (owner, 17 Dec 2026): window sizes stay whole under the zoom, and measured positions are converted. */
import postcss from 'postcss';
import { pagePoint, pageRect, pageScale, pageViewport } from '@apex/shared-utilities';

const plugin = require('../postcss-apex-zoom.cjs');
const run = (css: string) => postcss([plugin()]).process(css, { from: undefined }).css;

const zoomTo = (scale: number) => {
  const html = document.documentElement;
  Object.defineProperty(html, 'offsetWidth', { configurable: true, value: 1000 / scale });
  html.getBoundingClientRect = () => ({ width: 1000 }) as DOMRect;
};

describe('viewport units', () => {
  it('divides every vh / vw by the zoom, also inside calc and min', () => {
    expect(run('a{height:100vh}')).toBe('a{height:calc(100vh / var(--apex-zoom, 1))}');
    expect(run('a{max-height:calc(100dvh - 24px);width:min(92vw, 520px)}'))
      .toBe('a{max-height:calc(calc(100dvh / var(--apex-zoom, 1)) - 24px);width:min(calc(92vw / var(--apex-zoom, 1)), 520px)}');
  });
  it('leaves other values, addresses and media queries alone', () => {
    for (const css of ['a{width:100%;margin:8px}', 'a{background:url(x-10vh.png)}', '@media (min-width:1024px){a{color:red}}']) expect(run(css)).toBe(css);
  });
});

describe('measured positions', () => {
  beforeEach(() => { (globalThis as any).DOMRect ??= class { constructor(public x: number, public y: number, public width: number, public height: number) {} }; });

  it('are converted to page pixels at 90%', () => {
    zoomTo(0.9);
    expect(pageScale()).toBeCloseTo(0.9);
    const box = document.createElement('div');
    box.getBoundingClientRect = () => ({ x: 90, y: 180, width: 360, height: 18 }) as DOMRect;
    const rect = pageRect(box);
    expect([rect.x, rect.y, rect.width, rect.height].map(Math.round)).toEqual([100, 200, 400, 20]);
    expect(Math.round(pagePoint({ clientX: 90, clientY: 0 }).x)).toBe(100);
    expect(pageViewport().width).toBeCloseTo(window.innerWidth / 0.9);
  });
  it('are unchanged at normal size', () => {
    zoomTo(1);
    expect(pageScale()).toBe(1);
    expect(pagePoint({ clientX: 85, clientY: 5 })).toEqual({ x: 85, y: 5 });
  });
});
