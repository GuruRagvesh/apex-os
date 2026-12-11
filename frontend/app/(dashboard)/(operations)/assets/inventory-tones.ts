import type { HeroTone } from '@apex/shared-ui';

/** Hero tiles (canvas page 18): the stock counts, plus Check with HR. */
const BASE: Record<string, HeroTone> = {
  ALL: { label: 'All assets', text: '#0A1B42', fill: '#FFFFFF', border: '#E3E7EE', dot: '#0A1B42', hint: 'Every asset the company has. Returned to the vendor or scrapped are not counted.' },
  FREE: { label: 'Free', text: '#2E7D4F', fill: '#E9F7EF', border: '#CDEBD8', dot: '#2E7D4F', hint: 'Available: not with anyone, ready to assign.' },
  IN_USE: { label: 'In use', text: '#18468B', fill: '#F0F7FF', border: '#C9D6EA', dot: '#18468B', hint: 'Allocated, or held on an asset form (reserved or return pending).' },
  IN_REPAIR: { label: 'In repair', text: '#977428', fill: '#FFFCEB', border: '#F3E6B3', dot: '#977428', hint: 'Away for repair.' },
};

const CHECK_HINT = 'Assignments with an unclear record. Check with HR, then Resolve.';
const CHECK_RED: HeroTone = { label: 'Check with HR', text: '#B91C1C', fill: '#FDF1F1', border: '#F3C9C9', dot: '#B91C1C', hint: CHECK_HINT };
const CHECK_CALM: HeroTone = { label: 'Check with HR', text: '#0A1B42', fill: '#FFFFFF', border: '#E3E7EE', dot: '#9AA3B2', hint: CHECK_HINT };

/** Check with HR is red only when there is something to check (owner, 9 Dec 2026); otherwise a calm tile. */
export function inventoryTones(checkCount: number | undefined): Record<string, HeroTone> {
  return { ...BASE, CHECK: (checkCount ?? 0) > 0 ? CHECK_RED : CHECK_CALM };
}
