// Finish run C (1024 and 820 px): the designs pin each KPI card's sub-line to
// the card's bottom (.kc>.ks:last-child{margin-top:auto;padding-top:4px}), so
// when cards in a row stretch to the tallest one, every sub-line sits on the
// same line. Workday's KPI rule (.wdk, also used by Team) set it to 4 px and
// broke that. jsdom has no layout, so the test reads the rule.
import fs from 'node:fs';
import path from 'node:path';

it('Workday and Team KPI sub-lines are pinned to the card bottom, as in the designs', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'workday', 'workday.module.css'), 'utf8');
  const rule = css.match(/\.wdk \.ks\.ks\s*\{([^}]*)\}/);
  expect(rule).not.toBeNull();
  expect(rule![1]).toMatch(/margin-top:\s*auto;/);
  expect(rule![1]).toMatch(/padding-top:\s*4px;/);
});
