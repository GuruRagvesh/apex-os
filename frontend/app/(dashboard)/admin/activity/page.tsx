// APEX WORKFORCE › Activity log (owner, 14 Dec 2026): the Activity log page on its own, without
// the Settings tabs around it. The screen itself shows it to team lead and up only.
import { ActivityLogScreen } from '@apex/system-audit';

export default function ActivityLogPage() {
  return (
    <div className="apex-green-section">
      <ActivityLogScreen />
    </div>
  );
}
