import { Suspense } from 'react';
import { SettingsCenter } from '@/components/settings/SettingsCenter';

export default function SettingsPage() {
  // apex-green-section: the green theme (canvas page 34, owner 7 Dec 2026) covers every Settings tab.
  return <div className="apex-green-section"><Suspense fallback={null}><SettingsCenter /></Suspense></div>;
}
