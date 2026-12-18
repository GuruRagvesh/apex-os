import { readFileSync } from 'fs';
import { join } from 'path';

// Owner, 18 Dec 2026: every page fills the width at any browser zoom. A max width on the page frame left an
// empty strip on the right whenever a tab was zoomed out (Sales CRM leads, and every other page).
describe('page frame width', () => {
  it('the page frame has no maximum width', () => {
    const layout = readFileSync(join(__dirname, '..', 'app', '(dashboard)', 'layout.tsx'), 'utf8');
    const frame = /className="(apex-page-frame[^"]*)"/.exec(layout)?.[1];
    expect(frame).toBe('apex-page-frame w-full');
  });
});
