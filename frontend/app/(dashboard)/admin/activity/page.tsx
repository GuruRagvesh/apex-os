// The Activity log lives in Settings now (owner, 2026-11-26): Organization › Activity log
// for Admin, Super Admin and Manager; Team › Activity log for Team Lead. This thin route
// keeps old links and bookmarks working by sending them there.
import { redirect } from 'next/navigation';
import { ACTIVITY_LOG_SETTINGS_PATH } from '@apex/system-audit';

export default function ActivityLogPage() {
  redirect(ACTIVITY_LOG_SETTINGS_PATH);
}
