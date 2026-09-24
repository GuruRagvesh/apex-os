// Thin route adapter, matching the other attendance routes: the screen lives
// in a component and the route just mounts it. Access is decided by the server
// on the request the screen makes — this route grants nothing.
import { AttendanceAnalytics } from '@/components/attendance/AttendanceAnalytics';

export default function AttendanceAnalyticsPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="apex-text text-xl font-semibold">Attendance analytics</h1>
        <p className="apex-text-muted mt-1 text-sm">
          Company attendance from the official record, with each figure measured against a stated
          population.
        </p>
      </div>
      <AttendanceAnalytics />
    </div>
  );
}
