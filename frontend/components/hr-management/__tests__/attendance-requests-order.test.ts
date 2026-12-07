import { shownRequests } from '../attendance/attendance-requests';
import type { RequestRow } from '../attendance/attendance-types';

const row = (id: string, forFrom?: string, forTo?: string) => ({ id, forFrom, forTo } as unknown as RequestRow);
const rows = [row('a', '2026-12-01', '2026-12-01'), row('b', '2026-12-02', '2026-12-04'), row('c', '2026-12-05', '2026-12-05'), row('d')];

describe('shownRequests (parity rows 12 and 16)', () => {
  it('no day chosen, oldest first: the server order unchanged', () => {
    expect(shownRequests(rows, '', 'old').map((r) => r.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('newest first reverses the order', () => {
    expect(shownRequests(rows, '', 'new').map((r) => r.id)).toEqual(['d', 'c', 'b', 'a']);
  });
  it('a chosen day keeps requests that cover it, leave ranges included', () => {
    expect(shownRequests(rows, '2026-12-03', 'old').map((r) => r.id)).toEqual(['b']);
    expect(shownRequests(rows, '2026-12-05', 'old').map((r) => r.id)).toEqual(['c']);
    expect(shownRequests(rows, '2026-12-09', 'old')).toEqual([]);
  });
});
