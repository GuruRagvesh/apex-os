'use client';

// DEV ONLY. The Assets tab in the same frame as the design file (empty
// sidebar column, same <main> padding) so the content areas compare pixel for
// pixel. Fed with the design's own sample data (assets-design-fixture.ts).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { HrShellView } from '@/components/hr-management/hr-shell';
import { AssetsTab } from '@/components/hr-management/assets/assets-tab';
import { ASSETS_DESIGN_FIXTURE } from '@/components/hr-management/assets/assets-design-fixture';

const TABS = [
  { key: 'people', label: 'People', href: '/dev/hr-people-fixture' },
  { key: 'attendance', label: 'Attendance', href: '/dev/hr-attendance-fixture' },
  { key: 'assets', label: 'Assets', href: '/dev/hr-assets-fixture' },
] as const;

// Add opens on Laptop, as the design's Add dialog does (fixture only).
const FIXTURE = { ...ASSETS_DESIGN_FIXTURE, addTypeId: 'type-Laptop' };

const FRAME = `
.fx-app{display:grid;grid-template-columns:216px 1fr;min-height:100vh;background:#f6f7f3}
.fx-main{padding:16px 22px 40px;min-width:0}
@media (min-width:1600px){.fx-main{max-width:1560px}}
@media (max-width:1024px){.fx-app{grid-template-columns:64px 1fr}}
@media (max-width:720px){.fx-app{grid-template-columns:1fr}.fx-side{display:none}.fx-main{padding:10px 10px 30px}}
`;

export function AssetsFixturePage() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={client}>
      <div className="fx-app">
        <style>{FRAME}</style>
        <div className="fx-side" aria-hidden="true" />
        <main className="fx-main">
          <HrShellView tabs={TABS as never} current="assets">
            <AssetsTab fixture={FIXTURE} />
          </HrShellView>
        </main>
      </div>
    </QueryClientProvider>
  );
}
