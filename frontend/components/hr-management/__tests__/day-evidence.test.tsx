// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { PersonDayPanel } from '../../attendance/analytics/PersonDayPanel';
import { attendanceApi } from '../attendance/attendance-api';

const get = api.get as jest.Mock;
const noop = () => undefined;
const IN = '2026-12-28T04:00:00.000Z';
const OUT = '2026-12-28T13:10:00.000Z';
const punch = (id: string, type: string, at: string, photoCaptured = true) => ({ id, type, serverOccurredAt: at, locationVerification: 'VERIFIED', photoCaptured, accuracyMeters: 12 });
const DAY = {
  businessDate: '2026-12-28',
  official: { status: 'PRESENT', evaluationState: 'FINALIZED', calculationReason: null, exceptionFlags: [], punchInAt: IN, punchOutAt: OUT, presenceSpanMinutes: 550, effectiveWorkMinutes: 550, breakMinutes: 0, lateMinutes: 0, locked: true },
  punchEvidence: [punch('a', 'PUNCH_IN', IN), punch('b', 'PUNCH_OUT', OUT)],
  workSessions: [], regularizations: [],
};
const available = (at: string, url: string) => ({ at, photo: 'AVAILABLE', url, mirror: false });
const open = (day: object, hr = true) => {
  get.mockResolvedValue(day);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PersonDayPanel person={{ id: 'u1', name: 'Test One', department: 'Ops', employeeId: 'E1' }} date="2026-12-28" isHr onClose={noop} onOpenReviews={noop} {...(hr ? { loadDay: attendanceApi.personDay } : {})} />
    </QueryClientProvider>,
  );
};

beforeEach(() => jest.clearAllMocks());

describe('Evidence in the Daily register day panel', () => {
  it('shows the punch in and the punch out photo, and opens one large', async () => {
    const { container } = open({ ...DAY, photos: { punchIn: available(IN, 'https://signed.example/in'), punchOut: available(OUT, 'https://signed.example/out') } });
    const first = await screen.findByRole('button', { name: /View Punch in .* photo/ });
    expect(get).toHaveBeenCalledWith('/hr-analytics/attendance/daily/u1/2026-12-28');
    expect([...container.querySelectorAll('img')].map((i) => i.getAttribute('src'))).toEqual(['https://signed.example/in', 'https://signed.example/out']);
    fireEvent.click(first);
    expect(screen.getByRole('dialog', { name: /Punch in .* photo/ }).querySelector('img')?.getAttribute('src')).toBe('https://signed.example/in');
  });

  it('says which punch has no photo, which photo cannot be loaded, and which time was not punched in Apex', async () => {
    open({ ...DAY, punchEvidence: [punch('a', 'PUNCH_IN', IN)], photos: { punchIn: { at: IN, photo: 'UNAVAILABLE', url: null }, punchOut: null } });
    expect(await screen.findByText(/Photo taken, but it cannot be loaded here/)).toBeTruthy();
    expect(screen.getByText('No photo was recorded with this time')).toBeTruthy();
  });

  it('keeps the plain message for a day with no punch at all', async () => {
    open({ ...DAY, official: { ...DAY.official, punchInAt: null, punchOutAt: null }, punchEvidence: [], photos: { punchIn: null, punchOut: null } });
    expect(await screen.findByText('No punch evidence was recorded for this day.')).toBeTruthy();
  });

  it('leaves the Attendance Console panel as it was: its own read, no photos', async () => {
    const { container } = open(DAY, false);
    expect((await screen.findAllByText(/Photo captured/)).length).toBe(2);
    expect(get).toHaveBeenCalledWith('/attendance/console/detail/u1/2026-12-28');
    expect(container.querySelector('img')).toBeNull();
  });
});
