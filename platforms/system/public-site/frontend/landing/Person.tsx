import { ACCENT } from './theme';

// Small drawn portraits for sample owners: no real person is shown.
const PEOPLE = [
  { bg: ACCENT.blue.bg, skin: '#E8B48C', hair: '#3A2A22', top: '#2A5FB0', long: false },
  { bg: ACCENT.orange.bg, skin: '#8D5A3C', hair: '#1E1512', top: '#7C6BC4', long: true },
  { bg: ACCENT.green.bg, skin: '#F0C7A4', hair: '#7A4A26', top: '#18468B', long: true },
  { bg: ACCENT.purple.bg, skin: '#A86F4A', hair: '#17120F', top: '#E0A13A', long: false },
  { bg: ACCENT.yellow.bg, skin: '#C98F66', hair: '#2B1D16', top: '#3F8F6B', long: true },
  { bg: ACCENT.red.bg, skin: '#EBBD98', hair: '#54382A', top: '#0A1B42', long: false },
];

export function Person({ i, size }: { i: number; size?: string }) {
  const p = PEOPLE[i % PEOPLE.length];
  return (
    <svg viewBox="0 0 40 40" width={size ?? '1em'} height={size ?? '1em'} aria-hidden style={{ borderRadius: '50%', display: 'block' }}>
      <rect width="40" height="40" fill={p.bg} />
      {p.long && <path d="M10 18a10 10 0 0 1 20 0v12H10z" fill={p.hair} />}
      <path d="M6 42c0-9 6-13 14-13s14 4 14 13z" fill={p.top} />
      <rect x="17" y="23" width="6" height="8" rx="3" fill={p.skin} />
      <circle cx="20" cy="18" r="7.5" fill={p.skin} />
      <path d="M12 17c0-6 3.5-9 8-9s8 3 8 9c-2-1-3-3-4-4-3 2-8 2-12 4z" fill={p.hair} />
    </svg>
  );
}
