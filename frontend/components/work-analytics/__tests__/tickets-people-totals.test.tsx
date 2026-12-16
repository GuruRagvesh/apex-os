// Same React pinning as tickets-page.test.tsx. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { fireEvent, render, screen } from '@testing-library/react';
import { TicketsPeople } from '../tickets/tickets-views';
import { TICKETS_DESIGN_FIXTURE as FX } from '../tickets/tickets-design-fixture';
import type { TicketsPeopleData } from '../tickets/tickets-types';

// Owner, 15 Dec: the cards said 573 h / 111 finished, the Work by person total 561 / 99.
// The table now ends on rows that add up to the cards, in both views.
const base = FX.people.data as TicketsPeopleData;
const s = (f: (r: TicketsPeopleData['rows'][number]) => number) => base.rows.reduce((a, r) => a + f(r), 0);
// Cards = every person row + tickets nobody owns yet (12 h, 12 finished, 2 open, 1 waiting, 1 overdue).
const notListed = { hours: 12, finished: 12, openNow: 2, waitingForReview: 1, overdue: 1 };
const data: TicketsPeopleData = {
  ...base,
  notListed,
  kpis: {
    ...base.kpis,
    hoursTracked: { ...base.kpis.hoursTracked, hours: Math.round((s((r) => r.hours ?? 0) + 12) * 10) / 10 },
    finished: { ...base.kpis.finished, finished: s((r) => r.finished) + 12 },
    openNow: { ...base.kpis.openNow, total: s((r) => r.openNow) + 2 },
    overdueNow: { ...base.kpis.overdueNow, total: s((r) => r.overdue) + 1 },
  },
};
const num = (s: string | null) => Number((s ?? '').replace(/[^\d.]/g, ''));
const cells = (label: RegExp) => [...screen.getByText(label).closest('tr')!.querySelectorAll('td')].map((td) => td.textContent);

describe('Work by person adds up to the cards', () => {
  it.each(['Needs attention', 'Everyone'])('%s: shown rows + people not shown + not listed = the cards', (view) => {
    render(<TicketsPeople data={data} />);
    if (view === 'Everyone') fireEvent.click(screen.getByRole('tab', { name: /Everyone/ }));
    const total = cells(/Total, as on the cards/);
    expect(num(total[1])).toBe(Math.round(data.kpis.hoursTracked.hours!));
    expect(num(total[2])).toBe(data.kpis.finished.finished);
    expect(num(total[3])).toBe(data.kpis.openNow.total);
    const parts = [cells(/^\d+ of \d+ people$/), ...(view === 'Needs attention' ? [cells(/not shown here/)] : []), cells(/not listed/)];
    const finished = parts.reduce((s, c) => s + num(c[2]), 0);
    const open = parts.reduce((s, c) => s + num(c[3]), 0);
    expect(finished).toBe(data.kpis.finished.finished);
    expect(open).toBe(data.kpis.openNow.total);
  });

  it('no "not listed" or extra total row when the rows already are everything', () => {
    const none = { ...data, notListed: { hours: null, finished: 0, openNow: 0, waitingForReview: 0, overdue: 0 } };
    render(<TicketsPeople data={none} />);
    fireEvent.click(screen.getByRole('tab', { name: /Everyone/ }));
    expect(screen.queryByText(/not listed/)).toBeNull();
    expect(screen.queryByText(/Total, as on the cards/)).toBeNull();
  });
});
