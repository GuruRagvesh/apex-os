// DEV ONLY: the Attendance tab in the design's frame, to compare the page with
// the owner's hr-attendance.html design. Not served in production builds.
import { notFound } from 'next/navigation';
import { AttendanceFixturePage } from './attendance-fixture-page';

export default function HrAttendanceFixture() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <AttendanceFixturePage />;
}
