'use client';

// DEV ONLY. Lays the People tab out in the same frame as the design file
// (an empty column where the design's sidebar is: 216px above 1024px, 64px down
// to 721px, none below; the same <main> padding), so the content areas can be
// compared pixel for pixel at the same window width.
import { HrShellView } from '@/components/hr-management/hr-shell';
import { PeopleTab } from '@/components/hr-management/people/people-tab';
import { PEOPLE_DESIGN_FIXTURE } from '@/components/hr-management/people/people-design-fixture';

const TABS = [
  { key: 'people', label: 'People', href: '/dev/hr-people-fixture' },
  { key: 'attendance', label: 'Attendance', href: '/dev/hr-people-fixture' },
  { key: 'assets', label: 'Assets', href: '/dev/hr-people-fixture' },
] as const;

const FRAME = `
.fx-app{display:grid;grid-template-columns:216px 1fr;min-height:100vh;background:#f6f7f3}
.fx-main{padding:16px 22px 40px;min-width:0}
@media (min-width:1600px){.fx-main{max-width:1560px}}
@media (max-width:1024px){.fx-app{grid-template-columns:64px 1fr}}
@media (max-width:720px){.fx-app{grid-template-columns:1fr}.fx-side{display:none}.fx-main{padding:10px 10px 30px}}
`;

export function PeopleFixturePage() {
  return (
    <div className="fx-app">
      <style>{FRAME}</style>
      <div className="fx-side" aria-hidden="true" />
      <main className="fx-main">
        <HrShellView tabs={TABS as never} current="people">
          <PeopleTab fixture={PEOPLE_DESIGN_FIXTURE} />
        </HrShellView>
      </main>
    </div>
  );
}
