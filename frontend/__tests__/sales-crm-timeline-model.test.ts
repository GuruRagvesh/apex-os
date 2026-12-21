import { crmDay, crmGroupOf, typeCounts } from '@/components/attendance-v2/home/timeline-v2/crm-model';
import type { TimelineDayData } from '@/components/attendance-v2/home/timeline-v2/model';

// Sales CRM Productivity Timeline rules (owner, 21 Dec 2026).
describe('Sales CRM timeline model', () => {
  const day = (over: Partial<TimelineDayData> = {}): TimelineDayData => ({ seg: [], ev: [], ses: [[600, 1200, 0, '']], s1: 600, s2: 1200, ...over });

  it('groups the 15 operations into the agreed colours', () => {
    expect(crmGroupOf('Lead Created')).toBe('lead');
    expect(crmGroupOf('Lead Updated')).toBe('lead');
    expect(crmGroupOf('Status Changed')).toBe('stage');
    expect(crmGroupOf('Owner Changed')).toBe('owner');
    expect(crmGroupOf('Follow-up Done')).toBe('fu');
    expect(crmGroupOf('Call')).toBe('act');
    expect(crmGroupOf('REQ:Trainer Selected')).toBe('req');
    expect(crmGroupOf('Deal Updated')).toBe('deal');
    expect(crmGroupOf('Lead Merged')).toBe('merge');
    expect(crmGroupOf('Ownership Transfer Requested')).toBeNull();
  });

  it('an action counts the gap since the session start, capped at 30 minutes; under 2 minutes is a marker only', () => {
    const d = crmDay(day(), [[620, 'Lead Created', 'Acme', ''], [621, 'Status Changed', 'Acme', 'Cold → Level 1'], [700, 'Call', 'Beta', '']]);
    const crm = d.bars.filter((b) => b.kind === 'crm' || b.kind === 'so');
    expect(crm.map((b) => [b.a, b.b, b.kind])).toEqual([[600, 620, 'crm'], [670, 700, 'crm']]);
    expect(d.markers.map((m) => m.actions.length)).toEqual([2, 1]);
    expect(d.totals.crm).toBe(50);
  });

  it('a break resets the gap and the rest of the session is untracked', () => {
    const d = crmDay(day({ seg: [[640, 660, 'brk', 'lunch', '', '']] }), [[665, 'Email', 'Acme', '']]);
    expect(d.bars.find((b) => b.kind === 'crm')).toMatchObject({ a: 660, b: 665 });
    const untr = d.bars.filter((b) => b.kind === 'untr').map((b) => [b.a, b.b]);
    expect(untr).toEqual([[600, 640], [665, 1200]]);
    expect(d.totals.brk).toBe(20);
  });

  it('after the last action of a session the system closed, the time is not logged out', () => {
    const d = crmDay(day({ ses: [[600, 900, 1, 'AUTO_CLOSE']], s2: 900 }), [[700, 'Call', 'Acme', '']]);
    expect(d.bars.find((b) => b.kind === 'auto')).toMatchObject({ a: 700, b: 900 });
  });

  it('counts actions per type, largest first', () => {
    const d = crmDay(day(), [[620, 'Call', '', ''], [620.5, 'Call', '', ''], [620.8, 'Email', '', '']]);
    expect(typeCounts(d.actions).map((t) => [t.type, t.n])).toEqual([['Call', 2], ['Email', 1]]);
  });
});
