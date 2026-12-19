/**
 * @jest-environment node
 *
 * WP-20 S6 F-U8: which links a Sales CRM bell row may open.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { SALES_CRM_HOME, SALES_CRM_SAFE_PATHS, isSafeCrmTarget } from '../../platforms/business/sales-crm/shared/frontend/api/sales-crm-realtime';

const ID = 'cmabc123xyz';

describe('F-U8 accepted targets', () => {
  it.each(SALES_CRM_SAFE_PATHS.map((path) => [path]))('accepts the page %s', (path) => {
    expect(isSafeCrmTarget(path)).toBe(true);
  });

  it.each([
    [`/sales-crm/requirements-sourcing/${ID}`],
    [`/sales-crm/clients/${ID}`],
    [`/sales-crm/trainers/${ID}`],
    [`/sales-crm/leads?leadId=${ID}`],
    [`/sales-crm/leads?leadId=${ID}&tab=followup`],
    [`/sales-crm/leads?tab=requirement&leadId=${ID}`],
    ['/sales-crm/requirements-sourcing?view=fulfilled'],
    [`/sales-crm/clients/${ID}?tab=requirements`],
    ['/sales-crm/leads?leadId=a_b-C9'],
    // The daily overdue summary opens Leads on "My overdue follow-ups" (18 Dec 2026).
    ['/sales-crm/leads?overdue=1'],
  ])('accepts %s', (target) => {
    expect(isSafeCrmTarget(target)).toBe(true);
  });

  it('accepts every target the backend catalogue can produce (read from its source, so a new shape cannot slip past)', () => {
    const source = readFileSync(join(__dirname, '..', '..', 'backend', 'src', 'modules', 'business', 'sales-crm', 'common', 'sales-crm-notification-copy.ts'), 'utf8');
    const literals = [...source.matchAll(/[`'](\/sales-crm[^`']*)[`']/g)].map((match) => match[1].replace(/\$\{\w+\}/g, ID));
    expect(literals.length).toBeGreaterThanOrEqual(10);
    expect(new Set(literals).size).toBeGreaterThanOrEqual(10);
    for (const literal of literals) expect({ literal, safe: isSafeCrmTarget(literal) }).toEqual({ literal, safe: true });
  });

  it('the workspace home is the fallback and is itself safe', () => {
    expect(SALES_CRM_HOME).toBe('/sales-crm');
    expect(isSafeCrmTarget(SALES_CRM_HOME)).toBe(true);
  });
});

describe('F-U8 rejected targets', () => {
  it.each([
    ['an external https URL', 'https://evil.test/sales-crm/leads'],
    ['an external http URL', 'http://evil.test'],
    ['a protocol-relative URL', '//evil.test/sales-crm/leads'],
    ['a protocol-relative URL that starts like a CRM path', '/sales-crm//evil.test'],
    ['javascript:', 'javascript:alert(1)'],
    ['JAVASCRIPT: in another case', 'JaVaScRiPt:alert(1)'],
    ['data:', 'data:text/html,<script>alert(1)</script>'],
    ['mailto:', 'mailto:someone@example.com'],
    ['a backslash path', '/sales-crm\evil'],
    ['a backslash in a detail id', '/sales-crm/clients/a\b'],
    ['an encoded dot segment', '/sales-crm/%2e%2e/admin'],
    ['an encoded slash', '/sales-crm/clients/a%2Fb'],
    ['an encoded query value', '/sales-crm/leads?leadId=a%20b'],
    ['a dot segment', '/sales-crm/../login'],
    ['a single dot segment', '/sales-crm/./leads'],
    ['a double slash inside the path', '/sales-crm/leads//x'],
    ['an unknown page', '/sales-crm/admin'],
    ['the planned pipeline page', '/sales-crm/pipeline'],
    ['a look-alike prefix', '/sales-crm-evil/leads'],
    ['a different workspace', '/hrms/leads'],
    ['an Apex page', '/dashboard'],
    ['a relative path', 'sales-crm/leads'],
    ['a wrong-case prefix', '/Sales-CRM/leads'],
    ['a trailing slash on a page', '/sales-crm/leads/'],
    ['a lead detail path (leads open by query only)', `/sales-crm/leads/${ID}`],
    ['a detail path with extra segments', `/sales-crm/clients/${ID}/edit`],
    ['a detail id with a dot', '/sales-crm/trainers/a.b'],
    ['a detail id that is too long', `/sales-crm/trainers/${'a'.repeat(65)}`],
    ['a detail page for a segment that has none', `/sales-crm/deals/${ID}`],
    ['an unknown query key', `/sales-crm/leads?leadId=${ID}&next=/login`],
    ['a search query (names must never travel in links)', '/sales-crm/leads?search=Acme'],
    ['only unknown keys', '/sales-crm/leads?redirect=https://evil.test'],
    ['a duplicated key', `/sales-crm/leads?leadId=${ID}&leadId=other`],
    ['an empty query', '/sales-crm/leads?'],
    ['an empty value', '/sales-crm/leads?leadId='],
    ['a key without a value', '/sales-crm/leads?leadId'],
    ['an extra equals sign', '/sales-crm/leads?leadId=a=b'],
    ['an unsafe value with a slash', '/sales-crm/leads?leadId=a/b'],
    ['an unsafe value with a dot', '/sales-crm/leads?tab=a.b'],
    ['a value that is a URL', '/sales-crm/leads?view=https://evil.test'],
    ['a value that is too long', `/sales-crm/leads?leadId=${'a'.repeat(65)}`],
    ['a fragment', `/sales-crm/leads?leadId=${ID}#token=secret`],
    ['a bare fragment', '/sales-crm/dashboard#x'],
    ['whitespace', '/sales-crm/leads ?leadId=1'],
    ['a newline', '/sales-crm/leads\n'],
    ['a NUL character', '/sales-crm/leads\u0000'],
    ['a tab', '/sales-crm/leads\t'],
    ['an empty string', ''],
    ['a very long target', `/sales-crm/leads?leadId=${'a'.repeat(400)}`],
  ])('rejects %s', (_label, target) => {
    expect(isSafeCrmTarget(target)).toBe(false);
  });

  it.each([[null], [undefined], [5], [{}], [[]], [true], [() => '/sales-crm']])('rejects a non-string (%p) without throwing', (value) => {
    expect(() => isSafeCrmTarget(value)).not.toThrow();
    expect(isSafeCrmTarget(value)).toBe(false);
  });
});
