// Same React pinning as team-page.test.tsx. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { render, screen, within } from '@testing-library/react';
import { TeamToday } from '../team/team-today';
import { TEAM_DESIGN_FIXTURE as FX } from '../team/team-design-fixture';
import { tm } from '../team/team-ui';
import type { TeamTodayData } from '../team/team-types';

// Owner, 15 Dec: day records are not written while attendance mode is off, so everyone
// showed red "not in yet". No record is grey "Attendance not recorded"; red only for an
// owner threshold (review over 2 days).
const base = FX.data as TeamTodayData;

describe('Team Today: no unfair red', () => {
  it('no attendance record: grey "Attendance not recorded", nobody on "Not in yet", nothing red', () => {
    const data: TeamTodayData = { ...base, rows: base.rows.map((r) => ({ ...r, attendance: null, firstIn: null, reasons: r.reasons.filter((w) => w !== 'notInYet' && w !== 'reviewOverTwoDays'), reviewOverTwoDays: 0 })) };
    const { container } = render(<TeamToday data={data} snapshotAt="2026-12-15T05:00:00.000Z" peopleInScope={data.rows.length} canOpenWork={false} />);
    expect(screen.getAllByText('Attendance not recorded').length).toBe(data.rows.length);
    expect(within(screen.getByRole('button', { name: /^Not in yet/ })).getByText('0')).toBeInTheDocument();
    expect(container.querySelector(`.${tm('al').split(' ').join('.')}`)).toBeNull();
    expect(container.querySelector(`.${tm('whyR').split(' ').join('.')}`)).toBeNull();
  });

  it('a recorded no-show is listed as not in yet, but not in red', () => {
    const [first, ...rest] = base.rows;
    const data: TeamTodayData = { ...base, rows: [{ ...first, attendance: 'ab', reasons: ['notInYet'], reviewOverTwoDays: 0 }, ...rest.map((r) => ({ ...r, reasons: [], reviewOverTwoDays: 0 }))] };
    const { container } = render(<TeamToday data={data} snapshotAt="2026-12-15T05:00:00.000Z" peopleInScope={data.rows.length} canOpenWork={false} />);
    expect(screen.getByText('not in yet, no leave')).toBeInTheDocument();
    expect(container.querySelector(`.${tm('whyR').split(' ').join('.')}`)).toBeNull();
  });
});
