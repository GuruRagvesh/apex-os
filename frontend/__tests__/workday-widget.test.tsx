/** The workday widget: one clock, honest attendance, per-user appearance. */

// Two React copies exist in this repository (root 18, frontend/node_modules 19); see notification-bell.test.tsx.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('../components/notifications/NotificationBell', () => ({ NotificationBell: () => <button type="button">Notifications</button> }));
jest.mock('../components/workday/BreakModal', () => ({ BreakModal: () => <div>break dialog</div> }));
jest.mock('../components/workday/MeetingChooser', () => ({ MeetingChooser: () => <div>meeting dialog</div> }));
jest.mock('../components/workday/EndDayModal', () => ({ EndDayModal: () => <div>end day dialog</div> }));
jest.mock('../components/attendance/PunchModal', () => ({ PunchModal: () => <div>punch out dialog</div> }));
const mockPunch = { punchEnabled: false, isLoading: false };
jest.mock('../components/attendance/useAttendanceV2', () => ({ useAttendanceV2: () => mockPunch }));
const mockDay = jest.fn();
jest.mock('../components/attendance-v2/my-attendance-v2-api', () => ({ getMyAttendanceTodayV2: () => mockDay() }));
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }), usePathname: () => '/tickets' }));
const mockRequest = jest.fn();
jest.mock('../components/workday/workday-action-request', () => ({ requestWorkdayAction: (action: string) => mockRequest(action) }));
jest.mock('@apex/shared-utilities', () => ({ ...jest.requireActual('@apex/shared-utilities'), useIsPhone: () => false }));
jest.mock('@apex/core-users/api', () => ({ usersApi: { getPreferences: jest.fn(), updatePreferences: jest.fn() } }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('../lib/api', () => ({ workdayApi: { getToday: jest.fn(), startBreak: jest.fn(async () => ({})) } }));

import { WorkdayWidget } from '@/components/workday/widget/WorkdayWidget';
import { WidgetAppearanceSetting } from '@/components/workday/widget/WidgetAppearanceSetting';
import { attendanceLook, breakMinutes, formatClock, widgetFace, workedSeconds } from '@/components/workday/widget/workday-time';
import { textMap } from '@/components/workday/widget/smoke-renderer';
import { useAuthStore } from '@apex/core-identity';
import { usersApi } from '@apex/core-users/api';
import { workdayApi } from '../lib/api';

HTMLCanvasElement.prototype.getContext = (() => null) as any; // jsdom has no graphics
const getToday = workdayApi.getToday as unknown as jest.Mock;
const prefs = usersApi as unknown as Record<'getPreferences' | 'updatePreferences', jest.Mock>;
const MIN = 60_000;
const T0 = new Date('2026-12-03T09:00:20.000Z').getTime();
const iso = (minutes: number) => new Date(T0 + minutes * MIN).toISOString();

const lunch = { breakType: 'LUNCH', startAt: iso(60), endAt: iso(90), durationMinutes: 30 };
/** A day started at T0 with a 30 minute lunch. `extra` is an open break. */
function dayAt(minutes: number, extra?: any, change: any = {}) {
  const session = { id: 's', status: extra ? 'ON_BREAK' : 'WORKING', startWorkAt: iso(0), logoutAt: null, totalBreakMinutes: 30, totalWorkMinutes: 0, breakLogs: extra ? [lunch, extra] : [lunch] };
  return { session, allSessions: [session], firstStartTime: iso(0), elapsedWorkMinutes: minutes - 30, focusedWorkMinutes: minutes - 30, totalBreakMinutes: 30, ...change };
}
const attendance = (change: any) => ({ outcome: 'IN_PROGRESS', modifiers: [], isInProgress: true, ...change }) as any;

describe('worked time', () => {
  it('comes from timestamps and stored minutes, so a long gap changes nothing', () => {
    const today = dayAt(120);
    const read = T0 + 120 * MIN;
    expect(formatClock(workedSeconds(today, read + 7_000, read))).toBe('01:30:07');
    expect(formatClock(workedSeconds(today, read + 3 * 60 * MIN, read))).toBe('04:30:00');
  });

  it('holds during a break or a meeting and takes finished meetings off', () => {
    const read = T0 + 125 * MIN;
    const pause = { breakType: 'TEA', startAt: iso(120), endAt: null };
    expect(formatClock(workedSeconds(dayAt(120, pause), read + 5 * MIN, read))).toBe('01:30:00');
    expect(breakMinutes(dayAt(120, pause, { totalBreakMinutes: 35 }), read + 5 * MIN, read)).toBe(40);
    const meeting = { breakType: 'MEETING', startAt: iso(120), endAt: null };
    expect(formatClock(workedSeconds(dayAt(120, meeting), read + 5 * MIN, read))).toBe('01:30:00');
    expect(breakMinutes(dayAt(120, meeting), read + 5 * MIN, read)).toBe(30);
    const after = dayAt(140, undefined, { focusedWorkMinutes: 95 });
    after.session.breakLogs.push({ breakType: 'MEETING', startAt: iso(120), endAt: iso(135), durationMinutes: 15 } as any);
    expect(formatClock(workedSeconds(after, T0 + 140 * MIN, T0 + 140 * MIN))).toBe('01:35:00');
  });

  it("follows the server's total when this computer's clock is wrong, and stands still once the day ended", () => {
    const wrong = T0 + 180 * MIN;
    expect(formatClock(workedSeconds(dayAt(120), wrong, wrong))).toBe('01:30:00');
    const ended = { session: { status: 'LOGGED_OUT', startWorkAt: iso(0), logoutAt: iso(500) }, focusedWorkMinutes: 470 };
    expect(formatClock(workedSeconds(ended, wrong, wrong))).toBe('07:50:00');
  });

  it('can draw any time, including past 99 hours', () => {
    expect(formatClock(123 * 3600 + 45 * 60 + 9)).toBe('123:45:09');
    for (const time of ['00:00:00', '01:23:45', '09:59:59', '123:45:09']) {
      const map = textMap(time);
      expect(map.data.reduce((a, b) => Math.min(a, b))).toBeLessThan(10); // something is drawn
      expect(map.data[0]).toBe(255); // and the corner stays empty
    }
  });
});

describe('attendance on the widget', () => {
  it('shows a day off by name and colour, but never guesses Absent', () => {
    expect(widgetFace({ session: null }, attendance({ outcome: 'HOLIDAY' }))).toEqual({ kind: 'status', text: 'Holiday', color: '#D9A514' });
    expect(widgetFace({ session: null }, attendance({ outcome: 'ABSENT' }))).toEqual({ kind: 'status', text: 'Absent', color: '#D94B68' });
    for (const outcome of [null, 'UNRESOLVED', 'PRESENT']) expect(widgetFace({ session: null }, attendance({ outcome }))).toEqual({ kind: 'status', text: 'Not started', color: null });
  });
  it('keeps a real session on a holiday, and uses the existing colours', () => {
    expect(widgetFace(dayAt(60), attendance({ outcome: 'HOLIDAY' }))).toEqual({ kind: 'timer' });
    expect(attendanceLook(attendance({}))?.color).toBe('#0D8A62');
    expect(attendanceLook(attendance({ modifiers: ['LATE'] }))?.color).toBe('#C45C0A');
    expect(attendanceLook(attendance({ outcome: 'HALF_DAY' }))?.color).toBe('#7C3AED');
    expect(attendanceLook(attendance({ outcome: 'PRESENT', modifiers: ['REGULARIZED'] }))?.label).toBe('Present');
    expect(attendanceLook(attendance({ outcome: 'UNRESOLVED' }))).toBeNull();
  });
});

describe('the widget', () => {
  const server: Record<string, any> = {};
  const as = (id: string) => act(() => useAuthStore.setState({ user: { id } as any }));
  const mount = (ui = <><WorkdayWidget /><WidgetAppearanceSetting userId="u1" toggle={() => null} /></>) =>
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
  const look = () => document.querySelector('section [data-appearance]')?.getAttribute('data-appearance');

  beforeEach(() => {
    localStorage.clear();
    for (const key of Object.keys(server)) delete server[key];
    mockPunch.punchEnabled = false;
    mockDay.mockResolvedValue(attendance({}));
    getToday.mockImplementation(async () => {
      const start = new Date(Date.now() - 44 * MIN).toISOString();
      const session = { id: 's', status: 'WORKING', startWorkAt: start, totalBreakMinutes: 0, breakLogs: [] };
      return { session, allSessions: [session], firstStartTime: start, focusedWorkMinutes: 44, totalBreakMinutes: 0 };
    });
    prefs.getPreferences.mockImplementation(async () => ({ ...server }));
    prefs.updatePreferences.mockImplementation(async (change: any) => Object.assign(server, change));
    useAuthStore.setState({ user: { id: 'u1' } as any });
  });

  it('keeps the time across minimize and restore, and changes appearance at once', async () => {
    mount();
    await waitFor(() => expect(screen.getByRole('timer').textContent).toMatch(/^00:44:0\d$/));
    fireEvent.click(screen.getByRole('button', { name: 'Minimize to smoke timer' }));
    expect(look()).toBe('mist');
    const restore = screen.getByRole('button', { name: /^00:44:0\d\. Open the workday widget$/ });
    fireEvent.click(screen.getByRole('radio', { name: /Blue & Gold/ }));
    expect(look()).toBe('blue-gold');
    expect(server).toEqual({ widgetAppearance: 'blue-gold' });
    // No graphics in this test browser: the time is still readable.
    await waitFor(() => expect(document.querySelector('section [data-plain="true"]')?.textContent).toMatch(/^00:44:/));
    fireEvent.click(restore);
    expect(screen.getByRole('timer').textContent).toMatch(/^00:44:/);
  });

  it("takes the account's saved choice, and never shows it to another person", async () => {
    server.widgetAppearance = 'blue-mist';
    const view = mount(<WorkdayWidget />);
    fireEvent.click(await screen.findByRole('button', { name: 'Minimize to smoke timer' }));
    await waitFor(() => expect(look()).toBe('blue-mist'));
    prefs.getPreferences.mockResolvedValue({});
    as('u2');
    fireEvent.click(await screen.findByRole('button', { name: 'Minimize to smoke timer' }));
    await waitFor(() => expect(look()).toBe('mist'));
    view.unmount();
  });

  it('keeps a choice made offline and sends it next time', async () => {
    prefs.updatePreferences.mockRejectedValueOnce(new Error('offline'));
    const first = mount();
    fireEvent.click(await screen.findByRole('radio', { name: /Blue Mist/ }));
    await act(async () => {});
    expect(server).toEqual({});
    first.unmount();
    mount();
    await waitFor(() => expect(server).toEqual({ widgetAppearance: 'blue-mist' }));
    expect((screen.getByRole('radio', { name: /Blue Mist/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('opens the existing dialogs, punches out where punching is on, and starts a call as a CALL break', async () => {
    mockPunch.punchEnabled = true;
    mount(<WorkdayWidget />);
    await waitFor(() => expect(screen.getByRole('timer')).toBeTruthy());
    // Call works since 8 Dec 2026 (owner): no dialog, just a CALL break that records its time.
    const call = screen.getByRole('button', { name: /^Call/ });
    expect(call.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(call);
    expect(screen.queryByText(/dialog$/)).toBeNull();
    await waitFor(() => expect((workdayApi as any).startBreak).toHaveBeenCalledWith({ breakType: 'CALL' }));
    for (const [name, dialog] of [['Take a break', 'break dialog'], ['Meeting', 'meeting dialog'], ['End Day', 'punch out dialog']]) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(screen.getByText(dialog)).toBeTruthy();
    }
  });

  it('shows a break as BREAK in dots, the time spent beside the title and the work held (owner, 15 Dec 2026)', async () => {
    getToday.mockImplementation(async () => {
      const start = new Date(Date.now() - 100 * MIN).toISOString();
      const tea = { breakType: 'TEA', startAt: new Date(Date.now() - 18 * MIN - 5_000).toISOString(), endAt: null };
      const session = { id: 's', status: 'ON_BREAK', startWorkAt: start, totalBreakMinutes: 18, breakLogs: [tea] };
      return { session, allSessions: [session], firstStartTime: start, focusedWorkMinutes: 82, totalBreakMinutes: 18 };
    });
    mount(<WorkdayWidget />);
    expect(await screen.findByText('BREAK')).toBeTruthy();
    expect(screen.getByText('On a break').textContent).toMatch(/18m$/);
    expect(screen.getByText(/^Work held at 1h 2\dm$/)).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull(); // no seconds while paused
    expect(screen.getByRole('button', { name: 'Resume work' })).toBeTruthy();
  });

  it('starts the day from the widget through Home', async () => {
    getToday.mockResolvedValue({ session: null });
    mount(<WorkdayWidget />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start your day' }));
    expect(mockRequest).toHaveBeenCalledWith('start');
    expect(mockPush).toHaveBeenCalledWith('/dashboard');
    expect(screen.queryByRole('timer')).toBeNull();
  });

  it('stays closed once closed', async () => {
    const first = mount(<WorkdayWidget />);
    fireEvent.click(await screen.findByRole('button', { name: 'Close workday widget' }));
    first.unmount();
    mount(<WorkdayWidget />);
    await act(async () => {});
    expect(screen.queryByRole('region')).toBeNull();
  });
it('pops out into a floating window where the browser has one, and comes back', async () => {
    mount(<WorkdayWidget />);
    await waitFor(() => expect(screen.getByRole('timer')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /^Pop out/ })).toBeNull(); // no floating windows in this browser
    cleanup();

    const frame = document.createElement('iframe');
    document.body.append(frame);
    const pip = { document: frame.contentDocument!, closed: false, innerWidth: 320, innerHeight: 262, setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window), resizeBy: jest.fn(), close() { this.closed = true; } };
    const requestWindow = jest.fn(async () => pip);
    (window as any).documentPictureInPicture = { window: null, requestWindow };
    try {
      document.head.append(Object.assign(document.createElement('style'), { textContent: '.page-rule { color: red; }' }));
      mount(<WorkdayWidget />);
      fireEvent.click(await screen.findByRole('button', { name: /^Pop out/ }));
      await waitFor(() => expect(pip.document.querySelector('section[aria-label="Workday widget"]')).toBeTruthy());
      expect(requestWindow).toHaveBeenCalledTimes(1);
      expect(document.querySelector('section[aria-label="Workday widget"]')).toBeNull(); // not in the page twice
      expect(pip.document.head.textContent).toContain('.page-rule'); // the page's styles came along
      // A dialog opens in the Apex tab, not in the small window.
      fireEvent.click(within(pip.document.body).getByRole('button', { name: 'Take a break' }));
      expect(within(document.body).getByText('break dialog')).toBeTruthy();
      expect(within(pip.document.body).queryByText('break dialog')).toBeNull();
      fireEvent.click(within(pip.document.body).getByRole('button', { name: 'Put the widget back in the page' }));
      expect(pip.closed).toBe(true);
      await waitFor(() => expect(document.querySelector('section[aria-label="Workday widget"]')).toBeTruthy());
    } finally {
      delete (window as any).documentPictureInPicture;
      frame.remove();
    }
  });
});
