// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as tickets-page.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('../use-work-access', () => ({ useWorkAccess: () => ({ data: undefined }) }));
jest.mock('../work-api', () => ({
  ...jest.requireActual('../work-api'),
  workApi: {
    getTicketsView: jest.fn(),
    getWorkdayView: jest.fn(),
    getProductivityView: jest.fn(),
    ticketsCsv: jest.fn(),
    workdayCsv: jest.fn(),
    productivityCsv: jest.fn(),
  },
}));

// The by-person CSV on Tickets, Workday and Productivity: an authenticated
// download (the API client, not a plain link) of the people table, with the
// same filters the table was drawn with. A failure says so; nothing is lost.
import type { ComponentType } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { workApi } from '../work-api';
import { TicketsTab } from '../tickets/tickets-tab';
import { WorkdayTab } from '../workday/workday-tab';
import { ProductivityTab } from '../productivity/productivity-tab';
import { TICKETS_DESIGN_FIXTURE } from '../tickets/tickets-design-fixture';
import { WORKDAY_DESIGN_FIXTURE } from '../workday/workday-design-fixture';
import { PRODUCTIVITY_DESIGN_FIXTURE } from '../productivity/productivity-design-fixture';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

type Page = { name: string; Tab: ComponentType; get: jest.Mock; csv: jest.Mock; fixture: Record<string, { filters?: { from: string; to: string } }>; file: string };
const PAGES: Page[] = [
  { name: 'Tickets', Tab: TicketsTab, get: workApi.getTicketsView as jest.Mock, csv: workApi.ticketsCsv as jest.Mock, fixture: TICKETS_DESIGN_FIXTURE, file: 'tickets-work-by-person' },
  { name: 'Workday', Tab: WorkdayTab, get: workApi.getWorkdayView as jest.Mock, csv: workApi.workdayCsv as jest.Mock, fixture: WORKDAY_DESIGN_FIXTURE, file: 'workday-by-person' },
  { name: 'Productivity', Tab: ProductivityTab, get: workApi.getProductivityView as jest.Mock, csv: (workApi as unknown as { productivityCsv: jest.Mock }).productivityCsv, fixture: PRODUCTIVITY_DESIGN_FIXTURE, file: 'productivity-by-person' },
];

function show(Tab: ComponentType) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Tab />
    </QueryClientProvider>,
  );
}

describe.each(PAGES)('$name: the by-person CSV', ({ Tab, get, csv, fixture, file }) => {
  const created = jest.fn(() => 'blob:csv');
  const revoked = jest.fn();
  let clicked: string[] = [];
  beforeEach(() => {
    window.history.replaceState(null, '', '/analytics/work#people');
    get.mockReset().mockImplementation((view: string) => Promise.resolve(fixture[view]));
    csv.mockReset();
    created.mockClear();
    revoked.mockClear();
    clicked = [];
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: revoked });
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.download);
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('is a working button, not "Coming soon"', async () => {
    show(Tab);
    const button = await screen.findByRole('button', { name: 'Download the list as CSV' });
    expect(button).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'CSV, coming soon' })).not.toBeInTheDocument();
  });

  it('downloads the people table with the dates it was drawn for', async () => {
    csv.mockResolvedValue(new Blob(['Person\n'], { type: 'text/csv' }));
    show(Tab);
    const used = fixture.people.filters!;
    fireEvent.click(await screen.findByRole('button', { name: 'Download the list as CSV' }));
    await act(async () => {});
    expect(csv).toHaveBeenCalledTimes(1);
    expect(csv.mock.calls[0][0]).toMatchObject({ from: used.from, to: used.to });
    expect(clicked).toEqual([`${file}-${used.from}-to-${used.to}.csv`]);
    expect(revoked).toHaveBeenCalledWith('blob:csv');
  });

  it('a failed download says so and the table stays', async () => {
    csv.mockRejectedValue(Object.assign(new Error('HTTP 500'), { status: 500 }));
    show(Tab);
    fireEvent.click(await screen.findByRole('button', { name: 'Download the list as CSV' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The file could not be prepared. Try again.');
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0);
  });
});
