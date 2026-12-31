import { loginWindow, withoutStrays } from '@/components/attendance-v2/home/timeline-v2/model';
import type { TimelineDayData, TimelineV2Data } from '@/components/attendance-v2/home/timeline-v2/model';

const month = (days: Record<string, Partial<TimelineDayData>>) => ({
  office: [570, 1110],
  days: Object.fromEntries(Object.entries(days).map(([k, x]) => [k, { seg: [], ev: [], ses: [], ...x }])),
}) as unknown as TimelineV2Data;
const D1 = '2026-09-01'; const D2 = '2026-09-02';

describe('Home timeline window', () => {
  it('runs from the earliest login to the latest logout of the month, with a margin', () => {
    expect(loginWindow(month({ [D1]: { s1: 591, s2: 1100 }, [D2]: { pin: 578, pout: 1176 } }), [D1, D2], null)).toEqual([554, 1200]);
  });
  it('a timer left running overnight does not pull the start to 12 AM', () => {
    const data = month({ [D1]: { s1: 591, s2: 1200, seg: [[0, 591, 'work', 't', 'POLICY_AUTO_STOP', 'out'], [591, 1200, 'work', 't', 'POLICY_AUTO_STOP', '']] } });
    const w = loginWindow(data, [D1], null);
    expect(w).toEqual([567, 1224]);
    expect(withoutStrays(data, w).days[D1].seg).toHaveLength(1);
    expect(data.days[D1].seg).toHaveLength(2);
  });
  it('a ticket falling due at night does not stretch it', () => {
    expect(loginWindow(month({ [D1]: { s1: 600, s2: 1100, ev: [[5, 'over', 't', ''], [1400, 'over', 't', '']] } }), [D1], null)).toEqual([580, 1120]);
  });
  it('keeps a logged-out timer that sits inside the window', () => {
    const data = month({ [D1]: { s1: 600, s2: 1100, seg: [[700, 720, 'work', 't', '', 'out']] } });
    expect(withoutStrays(data, loginWindow(data, [D1], null)).days[D1].seg).toHaveLength(1);
  });
  it('uses office hours with no logins, and always obeys a picked time range', () => {
    expect(loginWindow(month({}), [D1], null)).toEqual([548, 1132]);
    expect(loginWindow(month({ [D1]: { s1: 600, s2: 1100 } }), [D1], [0, 1440])).toEqual([0, 1440]);
  });
});
