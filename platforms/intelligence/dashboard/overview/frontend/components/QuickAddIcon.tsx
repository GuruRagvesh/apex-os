/**
 * The top bar's quick add mark (owner, 17 Dec 2026): a stopwatch with an energy bolt, a plus badge and speed lines.
 * Colours come from --apex-quick-* (globals.css): green and silver on TechnoEdge Green, blue and gold on TechnoEdge Blue.
 */
export function QuickAddIcon({ size = 34 }: { size?: number }) {
  const ink = { fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <svg className="apex-quick-icon" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {/* Speed lines, left to right: main colour, then energy colour, in turn. */}
      <g fill="none" strokeWidth="3.4" strokeLinecap="round">
        <path className="apex-quick-main-line" d="M4 22h11" />
        <path className="apex-quick-energy-line" d="M1 30h11" />
        <path className="apex-quick-main-line" d="M4 38h8" />
        <path className="apex-quick-energy-line" d="M7 46h8" />
      </g>
      <path {...ink} d="M33 6h10M38 6v6M53 12l5 5M55.500 14.500l-3 3" />
      <circle {...ink} cx="38" cy="33" r="21" />
      <path className="apex-quick-bolt" d="M42 18 27 36h9l-3 13 15-19h-9z" />
      <g>
        <circle className="apex-quick-badge" cx="52" cy="51" r="11" />
        <path className="apex-quick-plus" d="M52 45.500v11M46.500 51h11" />
      </g>
    </svg>
  );
}
