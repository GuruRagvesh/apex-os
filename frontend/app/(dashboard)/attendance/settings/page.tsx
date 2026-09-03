// Thin route adapter, matching the other dashboard routes. Access is decided by
// the server: the settings endpoints return 403 to anyone without HR or admin
// authority, and the component renders a "not available" panel rather than an
// empty page.
import { AttendanceSettings } from '@/components/attendance/AttendanceSettings';

export default function AttendanceSettingsPage() {
  return <AttendanceSettings />;
}
