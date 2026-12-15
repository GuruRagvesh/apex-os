'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CARD_DESIGNS, type CardId, type CardInput, type TextSlot, fillWish, wishIndex, wrapWords } from './celebration-cards';
import { celebrationFontClasses, CARD_FONTS } from './celebration-fonts';
import s from './celebration-card.module.css';

const SVG_NS = 'http://www.w3.org/2000/svg';
const artworkCache = new Map<string, Promise<string>>();

/** Confetti that plays once when the person's own card opens; reminder cards have none. */
const CONFETTI: Partial<Record<CardId, string>> = {
  'beige-blue': '/celebration-cards/confetti-blue.json',
  'watercolour-floral': '/celebration-cards/confetti-blue.json',
  'purple-floral': '/celebration-cards/confetti-blue.json',
  'sage-gold': '/celebration-cards/confetti-gold.json',
  'brown-typographic': '/celebration-cards/confetti-gold.json',
  'brown-watercolour': '/celebration-cards/confetti-gold.json',
};

function loadArtwork(file: string) {
  let pending = artworkCache.get(file);
  if (!pending) {
    pending = fetch(file).then((response) => {
      if (!response.ok) throw new Error(`Card artwork ${file} could not be loaded`);
      return response.text();
    });
    pending.catch(() => artworkCache.delete(file));
    artworkCache.set(file, pending);
  }
  return pending;
}

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number | undefined>, parent?: Element) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) if (value !== undefined) node.setAttribute(key, String(value));
  parent?.appendChild(node);
  return node;
}

function textAttrs(slot: TextSlot) {
  return {
    x: slot.x,
    y: slot.y,
    'font-size': slot.size,
    'font-weight': slot.weight,
    'font-style': slot.style,
    fill: slot.fill,
    'text-anchor': slot.anchor ?? 'middle',
    'letter-spacing': slot.spacing,
  };
}

function writeText(parent: Element, slot: TextSlot, text: string) {
  const node = svgEl('text', textAttrs(slot), parent);
  node.style.fontFamily = slot.font;
  node.textContent = text;
  return node;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');
}

type Props = CardInput & {
  card: CardId;
  /** Picks the day's wish; the same seed gives the same wish. */
  wishSeed: string;
};

/** One of the owner's Canva cards with the person's name, wish, photo and years drawn on it. */
export function CelebrationCard({ card, name, years, photoUrl, wishSeed }: Props) {
  const design = CARD_DESIGNS[card];
  const holder = useRef<HTMLDivElement>(null);
  const clipId = `celebration-photo-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  const [failed, setFailed] = useState(false);
  const confettiBox = useRef<HTMLDivElement>(null);
  const confetti = CONFETTI[card];

  useEffect(() => {
    const box = confettiBox.current;
    if (!confetti || !box) return; // plays for everyone, even with animation effects turned off (owner's choice)
    let player: { destroy(): void } | undefined;
    let cancelled = false;
    import('lottie-web').then(({ default: lottie }) => {
      if (cancelled) return;
      player = lottie.loadAnimation({
        container: box,
        renderer: 'svg',
        loop: false,
        autoplay: true,
        path: confetti,
        rendererSettings: { preserveAspectRatio: 'xMidYMid slice' },
      });
    }).catch(() => { /* the card still shows without confetti */ });
    return () => { cancelled = true; player?.destroy(); };
  }, [confetti]);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    loadArtwork(design.file).then((markup) => {
      const box = holder.current;
      if (cancelled || !box) return;
      box.innerHTML = markup;
      const svg = box.querySelector('svg');
      if (!svg) { setFailed(true); return; }
      svg.removeAttribute('width');
      svg.removeAttribute('height');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', design.label({ name, years }));

      // Room above or below the artwork, in the card's paper colour.
      const { width, height } = svg.viewBox.baseVal;
      const top = -(design.extendTop ?? 0);
      const fullHeight = height + (design.extendTop ?? 0) + (design.extendBottom ?? 0);
      svg.setAttribute('viewBox', `0 ${top} ${width} ${fullHeight}`);
      if (design.extendTop) {
        svg.insertBefore(svgEl('rect', { x: 0, y: top, width, height: fullHeight, fill: design.paper }), svg.firstChild);
        svgEl('rect', { x: 0, y: top, width, height: design.extendTop + 1.5, fill: design.paper }, svg);
      }
      if (design.extendBottom) {
        svg.insertBefore(svgEl('rect', { x: 0, y: 0, width, height: fullHeight, fill: design.paper }), svg.firstChild);
        const gradientId = `${clipId}-fade`;
        const gradient = svgEl('linearGradient', { id: gradientId, x1: 0, y1: 0, x2: 0, y2: 1 }, svgEl('defs', {}, svg));
        svgEl('stop', { offset: 0, 'stop-color': design.paper, 'stop-opacity': 0 }, gradient);
        svgEl('stop', { offset: 1, 'stop-color': design.paper, 'stop-opacity': 1 }, gradient);
        svgEl('rect', { x: 0, y: height - 34, width, height: 34.5, fill: `url(#${gradientId})` }, svg);
      }

      // Years where the Canva "25" was, kept under the flowers drawn over it.
      if (design.number) {
        const slot = svg.querySelector('#years-slot') as SVGGElement | null;
        const rootMatrix = svg.getScreenCTM();
        const slotMatrix = slot?.getScreenCTM();
        if (slot && rootMatrix && slotMatrix) {
          const m = rootMatrix.inverse().multiply(slotMatrix).inverse();
          const number = writeText(slot, design.number, String(years ?? 1));
          number.setAttribute('stroke', design.number.stroke);
          number.setAttribute('stroke-width', '5');
          number.setAttribute('paint-order', 'stroke');
          number.setAttribute('stroke-linejoin', 'round');
          number.setAttribute('transform', `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`);
        }
      }

      const layer = svgEl('g', {}, svg);
      if (design.photo) {
        const { cx, cy, r, ring } = design.photo;
        svgEl('circle', { cx, cy, r }, svgEl('clipPath', { id: clipId }, svgEl('defs', {}, layer)));
        svgEl('circle', { cx, cy, r: r + 2.2, fill: '#fff', stroke: ring, 'stroke-width': 1.4 }, layer);
        if (photoUrl) {
          const image = svgEl('image', { x: cx - r, y: cy - r, width: r * 2, height: r * 2, preserveAspectRatio: 'xMidYMid slice', 'clip-path': `url(#${clipId})` }, layer);
          image.setAttribute('href', photoUrl);
        } else {
          svgEl('circle', { cx, cy, r, fill: ring, opacity: 0.18 }, layer);
          writeText(layer, { x: cx, y: cy + r * 0.28, size: r * 0.8, font: CARD_FONTS.montserrat, weight: 500, fill: ring }, initials(name));
        }
      }

      const nameText = writeText(layer, design.name, design.name.format ? design.name.format(name) : name);
      // A long name wraps (small spaces) or shrinks to fit instead of running into the artwork.
      const room = design.name.maxWidth;
      if (room && nameText.getComputedTextLength() > room) {
        const words = nameText.textContent?.split(' ') ?? [];
        if (design.name.wrap && words.length > 1) {
          nameText.textContent = '';
          [words[0], words.slice(1).join(' ')].forEach((part, index) => {
            const span = svgEl('tspan', { x: design.name.x, dy: index ? design.name.size * 1.05 : 0 }, nameText);
            span.style.fontFamily = design.name.font;
            span.textContent = part;
          });
        }
        const spans = [...nameText.querySelectorAll('tspan')] as SVGTSpanElement[];
        const widest = spans.length ? Math.max(...spans.map((span) => span.getComputedTextLength())) : nameText.getComputedTextLength();
        if (widest > room) nameText.setAttribute('font-size', String(Math.max(design.name.size * 0.6, design.name.size * (room / widest))));
      }
      for (const line of design.lines ?? []) writeText(layer, line, line.format({ name, years, photoUrl }));

      const wish = fillWish(design.wishes[wishIndex(wishSeed, design.wishes.length)], { name, years });
      const wishText = writeText(layer, design.wish, '');
      wrapWords(wish, design.wish.chars).forEach((line, index) => {
        const span = svgEl('tspan', { x: design.wish.x, dy: index ? design.wish.lineHeight : 0 }, wishText);
        span.style.fontFamily = design.wish.font; // the app's global font rule would override inheritance
        span.textContent = line;
      });
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [design, name, years, photoUrl, wishSeed, clipId]);

  if (failed) {
    return <div className={`${s.card} ${s.fallback}`} role="img" aria-label={design.label({ name, years })}>{design.label({ name, years })}</div>;
  }
  return (
    <div className={s.cardWrap}>
      <div ref={holder} className={`${s.card} ${celebrationFontClasses}`} />
      {confetti && <div ref={confettiBox} className={s.confetti} aria-hidden="true" />}
    </div>
  );
}
