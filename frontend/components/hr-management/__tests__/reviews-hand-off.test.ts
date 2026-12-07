import { HR_REQUESTS_HREF, reviewsHandOffTarget } from '../reviews-hand-off';

describe('reviewsHandOffTarget', () => {
  it('opens HR Attendance → Requests when a review link lands and the tab is on for this person', () => {
    expect(reviewsHandOffTarget({ initialTab: 'reviews', reload: false, attendanceOn: true })).toBe(HR_REQUESTS_HREF);
    expect(HR_REQUESTS_HREF).toBe('/analytics/hr/attendance#requests');
  });

  it('stays on the Attendance Console when the switch is off or access is unknown', () => {
    expect(reviewsHandOffTarget({ initialTab: 'reviews', reload: false, attendanceOn: false })).toBeNull();
    expect(reviewsHandOffTarget({ initialTab: 'reviews', reload: false, attendanceOn: undefined })).toBeNull();
  });

  it('never moves other tabs or a reload of the Console', () => {
    expect(reviewsHandOffTarget({ initialTab: 'analytics', reload: false, attendanceOn: true })).toBeNull();
    expect(reviewsHandOffTarget({ initialTab: 'attendance', reload: false, attendanceOn: true })).toBeNull();
    expect(reviewsHandOffTarget({ initialTab: 'reviews', reload: true, attendanceOn: true })).toBeNull();
  });
});
