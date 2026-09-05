import { readFileSync, readdirSync } from 'fs';
import { join, resolve, sep } from 'path';

const SLICE_API = '../../../platforms/workforce/leave/applications/frontend/api';
import {
  NO_CREDIT_ACTIONS,
  NO_REQUEST_ACTIONS,
  creditActions,
  creditStatusLabel,
  describeCompOffError,
  expiryDisplay,
  extensionNote,
  isStaleCompOffError,
  requestActions,
  requestStatusLabel,
  summarise,
  validityNote,
  type CompOffCreditView,
  type CompOffRequestView,
} from '../../../platforms/workforce/leave/applications/frontend/lib/comp-off-presentation';

/**
 * How the comp off screen presents what the server said.
 *
 * FIXTURES AVOID THE PRODUCTION DEFAULTS throughout -- 3 and 7 months, 21 days,
 * never 1/2/30. A screen rendering "1 month" for a policy configured at 3 looks
 * entirely convincing, and a fixture set to 1 cannot tell the two apart. That
 * mistake has produced four findings in this programme already.
 */

const TODAY = '2026-09-05';

const credit = (over: Partial<CompOffCreditView> = {}): CompOffCreditView => ({
  id: 'c1',
  earnedFromBusinessDate: '2026-08-09',
  grantedOn: '2026-09-05',
  expiresAt: '2026-12-05',
  originalExpiresAt: null,
  status: 'AVAILABLE',
  ...over,
});

const request = (over: Partial<CompOffRequestView> = {}): CompOffRequestView => ({
  id: 'r1',
  workedDate: '2026-08-09',
  reason: 'Worked the Sunday release',
  status: 'PENDING',
  requestedAt: '2026-08-10T09:00:00.000Z',
  decidedAt: null,
  decisionNote: null,
  grantedCreditId: null,
  ...over,
});

// ════════════════════════════════════════════════════════════════════════════
describe('status wording', () => {
  it('1. a pending claim names WHO is holding it', () => {
    // "Pending" alone sends everybody to chase HR, who are not deciding it.
    expect(requestStatusLabel('PENDING')).toMatch(/manager/i);
  });

  it('2. an unknown status is never rendered as though it were understood', () => {
    expect(requestStatusLabel('ESCALATED')).toBe('Unknown');
    expect(creditStatusLabel('FROZEN')).toBe('Unknown');
  });

  it('3. a spent credit says Taken, not Used', () => {
    expect(creditStatusLabel('USED')).toBe('Taken');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('expiry', () => {
  it('4. counts the days remaining', () => {
    expect(expiryDisplay(credit({ expiresAt: '2026-09-25' }), TODAY))
      .toMatchObject({ daysRemaining: 20, label: 'Expires in 20 days' });
  });

  it('5. THE LAST DAY IS INCLUSIVE — a credit expiring today is usable today', () => {
    // Telling somebody their entitlement is gone while they can still spend it
    // is the more expensive of the two mistakes.
    expect(expiryDisplay(credit({ expiresAt: TODAY }), TODAY))
      .toMatchObject({ label: 'Expires today', daysRemaining: 0, urgent: true });
  });

  it('6. yesterday is expired', () => {
    expect(expiryDisplay(credit({ expiresAt: '2026-09-04' }), TODAY).label).toBe('Expired');
  });

  it('7. a week out is urgent, eight days is not', () => {
    expect(expiryDisplay(credit({ expiresAt: '2026-09-12' }), TODAY).urgent).toBe(true);
    expect(expiryDisplay(credit({ expiresAt: '2026-09-13' }), TODAY).urgent).toBe(false);
  });

  it('8. AN UNREADABLE DATE IS SAID OUT LOUD, not rendered as a number', () => {
    const out = expiryDisplay(credit({ expiresAt: 'soon' }), TODAY);
    expect(out.label).toBe('Expiry unknown');
    expect(out.daysRemaining).toBeNull();
    expect(out.urgent).toBe(true);
  });

  it('9. a taken credit shows no countdown at all', () => {
    expect(expiryDisplay(credit({ status: 'USED', expiresAt: '2026-09-04' }), TODAY))
      .toMatchObject({ label: 'Taken', daysRemaining: null });
  });

  it('10. an extension is described by what it moved, or not mentioned', () => {
    expect(extensionNote(credit())).toBeNull();
    expect(extensionNote(credit({ originalExpiresAt: '2026-10-05' })))
      .toBe('Extended from 2026-10-05 to 2026-12-05.');
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('what the screen offers', () => {
  it('11. the owner of an available credit may ask for an extension', () => {
    expect(creditActions(credit(), { isOwner: true, policyHasCeiling: true }))
      .toMatchObject({ canAskForExtension: true, blockedReason: null });
  });

  it('12. SOMEBODY ELSE IS OFFERED NOTHING, and told nothing either', () => {
    // A refusal reason on a control that was never theirs leaks that the credit
    // exists and invites them to argue about it.
    expect(creditActions(credit(), { isOwner: false, policyHasCeiling: true }))
      .toEqual(NO_CREDIT_ACTIONS);
  });

  it.each([
    ['USED', /already been taken/i],
    ['EXPIRED', /already expired/i],
    ['CANCELLED', /cancelled/i],
  ])('13. a %s credit offers no extension, and says why', (status, pattern) => {
    const out = creditActions(credit({ status: status as any }), {
      isOwner: true, policyHasCeiling: true,
    });
    expect(out.canAskForExtension).toBe(false);
    expect(out.blockedReason).toMatch(pattern);
  });

  it('14. A POLICY WITH NO CEILING OFFERS NO EXTENSION', () => {
    // An absent maximum is an unwritten rule, not permission — and the screen
    // must not offer a button whose answer is already no.
    const out = creditActions(credit(), { isOwner: true, policyHasCeiling: false });
    expect(out.canAskForExtension).toBe(false);
    expect(out.blockedReason).toMatch(/maximum comp off validity/i);
    expect(out.blockedReason).toMatch(/HR/);
  });

  it('15. a manager may decide a pending claim', () => {
    expect(requestActions(request(), { isDecider: true, isOwner: false }))
      .toMatchObject({ canDecide: true });
  });

  it('16. NOBODY DECIDES THEIR OWN, even holding the decider role', () => {
    expect(requestActions(request(), { isDecider: true, isOwner: true }).canDecide).toBe(false);
  });

  it.each(['APPROVED', 'REJECTED'])('17. a %s claim offers no controls to anybody', (status) => {
    // A second Approve button promises a thing the server refuses, and the
    // person pressing it has no way to know until it fails.
    expect(requestActions(request({ status: status as any }), {
      isDecider: true, isOwner: true,
    })).toEqual(NO_REQUEST_ACTIONS);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('refusals a person can act on', () => {
  it('18. THE SERVER’S OWN MESSAGE WINS, because it knows the actual dates', () => {
    const err = {
      response: {
        data: {
          message: 'A comp off cannot be valid beyond 2027-02-05, which is 5 months from the grant.',
          refusal: 'UNRESOLVED_VALIDITY_POLICY',
        },
      },
    };
    expect(describeCompOffError(err)).toMatch(/2027-02-05/);
  });

  it('19. framework noise falls back to something meaningful', () => {
    const err = { response: { data: { refusal: 'NOT_A_QUALIFYING_DAY' } }, message: 'Request failed with status code 422' };
    expect(describeCompOffError(err)).toMatch(/Sunday/);
  });

  it('20. and an unrecognised failure still says what to do next', () => {
    const out = describeCompOffError(new Error('Network Error'));
    expect(out).toMatch(/try again|HR/i);
    expect(out).not.toMatch(/Network Error/);
  });

  it('21. a stale-world failure is distinguished from a wrong-input one', () => {
    // One is fixed by re-reading; the other never will be.
    expect(isStaleCompOffError({ response: { status: 409 } })).toBe(true);
    expect(isStaleCompOffError({ refusal: 'ALREADY_DECIDED' })).toBe(true);
    expect(isStaleCompOffError({ response: { status: 422, data: { refusal: 'FUTURE_DATE' } } }))
      .toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the summary at the top', () => {
  it('22. counts what is actually usable', () => {
    const out = summarise(
      [credit({ id: 'a' }), credit({ id: 'b', expiresAt: '2026-09-08' })],
      [request(), request({ id: 'r2', status: 'APPROVED' })],
      TODAY,
    );
    expect(out).toEqual({ available: 2, expiringSoon: 1, pendingClaims: 1 });
  });

  it('23. A LAPSED CREDIT STILL MARKED AVAILABLE IS NOT COUNTED', () => {
    // Nothing sweeps the status on a schedule, so a credit past its date keeps
    // the status it was given. Counting by status alone would tell somebody
    // they have days in hand that lapsed last month.
    const out = summarise(
      [credit({ id: 'a' }), credit({ id: 'stale', status: 'AVAILABLE', expiresAt: '2026-07-01' })],
      [],
      TODAY,
    );
    expect(out.available).toBe(1);
  });

  it('24. a credit with an unreadable expiry is not counted as usable either', () => {
    expect(summarise([credit({ expiresAt: 'whenever' })], [], TODAY).available).toBe(0);
  });

  it('25. spent and cancelled credits are not available', () => {
    const out = summarise(
      [credit({ id: 'a', status: 'USED' }), credit({ id: 'b', status: 'CANCELLED' })],
      [],
      TODAY,
    );
    expect(out.available).toBe(0);
  });

  it('25b. NOR IS ONE MARKED EXPIRED WHOSE DATE HAS NOT PASSED', () => {
    // The status and the date can disagree -- an extension that moved the date
    // without clearing the status, or a hand-edited row. USED and CANCELLED are
    // caught by the countdown returning nothing, so a summary that trusted the
    // date alone would still look correct on those two and quietly count this
    // one. The status is checked in its own right.
    const out = summarise(
      [credit({ id: 'odd', status: 'EXPIRED', expiresAt: '2026-12-05' })],
      [],
      TODAY,
    );
    expect(out.available).toBe(0);
    expect(out.expiringSoon).toBe(0);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('explaining the validity rule', () => {
  it('26. states the CONFIGURED months, not the approved default', () => {
    // 3 and 7, so a hardcoded "1 month / 2 months" cannot pass for a lookup.
    const out = validityNote({ defaultValidityMonths: 3, maximumTotalValidityMonths: 7 });
    expect(out).toMatch(/3 months/);
    expect(out).toMatch(/7 months/);
    expect(out).toMatch(/from the day it is granted/);
  });

  it('27. singular months read as months, not "1 months"', () => {
    expect(validityNote({ defaultValidityMonths: 1, maximumTotalValidityMonths: 1 }))
      .toMatch(/1 month\b/);
  });

  it('28. equal default and maximum says extensions are not possible', () => {
    expect(validityNote({ defaultValidityMonths: 3, maximumTotalValidityMonths: 3 }))
      .toMatch(/cannot be extended/i);
  });

  it('29. a legacy policy states its own DAYS', () => {
    expect(validityNote({ defaultValidityDays: 21 })).toMatch(/21 days/);
  });

  it('30. A HALF-CONFIGURED POLICY NEVER QUOTES THE DAYS FIGURE', () => {
    // The screen is the last place a half-written rule could get stated as
    // fact. Saying "21 days" here would put a rule nobody set in front of the
    // person it applies to.
    const out = validityNote({ defaultValidityMonths: 3, defaultValidityDays: 21 });
    expect(out).not.toMatch(/21/);
    expect(out).not.toMatch(/3 months/);
    expect(out).toMatch(/not fully configured/i);
  });

  it('31. and so does a policy with a maximum and no default', () => {
    expect(validityNote({ maximumTotalValidityMonths: 7, defaultValidityDays: 21 }))
      .toMatch(/not fully configured/i);
  });

  it('32. a policy with nothing configured says so rather than inventing 30', () => {
    expect(validityNote({})).toMatch(/not configured/i);
    expect(validityNote({ defaultValidityDays: 0 })).toMatch(/not configured/i);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('the shell decides nothing for itself', () => {
  const SLICE = '../../../platforms/workforce/leave/applications/frontend';
  const read = (relative: string) =>
    readFileSync(resolve(__dirname, `${SLICE}/${relative}`), 'utf8');

  it('33. NO ROLE COMPARISON IN THE BROWSER', () => {
    // The authority rule already exists in comp-off-workflow.ts and is enforced
    // by the server. A second copy here is the one nobody tests against the
    // real rules, so it offers a button the server refuses or hides one it
    // would have allowed.
    const source = read('components/CompOffWorkflow.tsx');
    expect(source).not.toMatch(/isHR|isAdmin|role\s*===|SUPER_ADMIN/);
    expect(source).not.toContain('reportingManagerId ===');
  });

  it('34. no date arithmetic in the shell either', () => {
    // Every expiry the screen shows is a date the server computed, or one
    // expiryDisplay derived under test. Adding days here would be a second
    // implementation of the validity rule.
    const source = read('components/CompOffWorkflow.tsx');
    expect(source).not.toMatch(/setUTCDate|setMonth|addMonths|addDays/);
  });

  it('35. every control comes from the presentation module', () => {
    const source = read('components/CompOffWorkflow.tsx');
    expect(source).toContain('creditActions(');
    expect(source).toContain('requestActions(');
    // A blocked action is EXPLAINED, not disabled: the reason is rendered.
    expect(source).toContain('actions.blockedReason');
  });

  it('36. EVERY PERSONAL CACHE KEY CARRIES THE VIEWER’S IDENTITY', () => {
    // A key that did not would serve the previous viewer's credits to the next
    // person in the same tab after a re-login, and the failure is silent.
    //
    // Checked KEY BY KEY, by reading each declaration rather than searching the
    // whole file. Asserting that the identity appears somewhere passes while
    // two keys carry it and the third does not, which is the shape this bug
    // actually takes.
    const api = read('api/comp-off-requests-api.ts');
    for (const key of ['credits', 'myRequests', 'awaitingMe']) {
      const at = api.indexOf(`${key}: (`);
      expect(at).toBeGreaterThan(-1);
      const declaration = api.slice(at, api.indexOf('as const', at));
      expect(declaration).toContain("userId ?? 'anonymous'");
    }
  });

  it('37. AND EVERY PERSONAL READ WAITS FOR THAT IDENTITY', () => {
    const source = read('components/CompOffWorkflow.tsx');
    expect(source).toContain('const identityResolved = Boolean(viewerId)');

    // Counted, not merely present. One query losing the gate while the others
    // keep it is the realistic regression, and a single toMatch cannot see it.
    // EVERY query here is personal, the workflow-switch read included: its
    // response carries this viewer's own validity rule.
    const queries = source.match(/useQuery\(\{/g) ?? [];
    const gated = source.match(/enabled: identityResolved/g) ?? [];
    expect(queries.length).toBeGreaterThan(1);
    expect(gated.length).toBe(queries.length);

    // And nothing opts out by hardcoding the switch open.
    expect(source).not.toMatch(/enabled: true/);
  });

  it('38. the claim workflow is hidden while the server says it is off', () => {
    // Not disabled, and not shown-and-failing: a control for a feature that is
    // not running is a promise nobody can keep.
    const source = read('components/CompOffWorkflow.tsx');
    expect(source).toContain('workflowOn');
    expect(source).toMatch(/enabled\.data\?\.enabled === true/);
  });
});

// ════════════════════════════════════════════════════════════════════════════
describe('no personal comp off data is cached without its viewer', () => {
  /**
   * Scanned across the whole frontend rather than asserted file by file.
   *
   * The bug this guards was not in one place: the same endpoint was read under
   * three different unscoped keys on three different screens, and a check
   * written against one of them would have passed while the other two leaked.
   * So the files are DISCOVERED, and a screen added later is covered without
   * anybody remembering to add it here.
   */
  const ROOTS = [
    resolve(__dirname, '../../../platforms/workforce/leave/applications/frontend'),
    resolve(__dirname, '../../../frontend/components/attendance'),
  ];

  /**
   * Comments are removed before anything is matched.
   *
   * Twice in this programme a guard has been satisfied — or tripped — by the
   * prose explaining it rather than by the code. The comment above this very
   * block names the unscoped keys it forbids.
   */
  const stripComments = (src: string) =>
    src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/[^\n]*/g, '$1');

  const sources = (): { path: string; code: string }[] => {
    const out: { path: string; code: string }[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) { walk(full); continue; }
        if (!/\.tsx?$/.test(entry.name)) continue;
        const raw = readFileSync(full, 'utf8');
        if (!/comp-?off/i.test(raw)) continue;
        out.push({ path: full, code: stripComments(raw) });
      }
    };
    for (const root of ROOTS) walk(root);
    return out;
  };

  it('39. the scan actually finds the files it claims to check', () => {
    // A discovery guard that discovers nothing passes every assertion below.
    const found = sources();
    expect(found.length).toBeGreaterThanOrEqual(5);
    const names = found.map((f) => f.path.split(sep).join('/'));
    expect(names.some((n) => n.endsWith('LeaveScreen.tsx'))).toBe(true);
    expect(names.some((n) => n.endsWith('AttendanceToday.tsx'))).toBe(true);
    expect(names.some((n) => n.endsWith('LeaveBalanceCard.tsx'))).toBe(true);
    expect(names.some((n) => n.endsWith('CompOffGrantPanel.tsx'))).toBe(true);
  });

  it('40. NO BARE PERSONAL CACHE KEY SURVIVES ANYWHERE', () => {
    // Every literal key array a READ is stored under, whose first element names
    // a per-person endpoint, must also carry something identifying who is
    // looking.
    //
    // NOT LIMITED TO COMP OFF. The leave-balance keys sit in the same card, are
    // read over the same session, and leak the same way; a check matching only
    // /comp-off/ passed while ['my-leave-balance', 'CASUAL'] beside it served
    // one person's entitlement to the next.
    //
    // READS ONLY. invalidateQueries takes a PREFIX, and a deliberately short
    // one there matches every viewer's entry — which causes a refetch, never a
    // disclosure. Failing those was this guard reporting a leak that does not
    // exist.
    const PERSONAL_ENDPOINT = /^(my-)?(comp-?off|leave-balance|comp-off-credits)/i;
    const CARRIES_VIEWER = /viewerId|user\?\.id|'anonymous'/;

    let keysChecked = 0;
    for (const { path, code } of sources()) {
      for (const rest of code.split('useQuery({').slice(1)) {
        const block = rest.slice(0, rest.indexOf('})'));
        const literal = (block.match(/queryKey:\s*\[[^\]]*\]/) ?? [])[0];
        if (!literal) continue;
        const first = literal.match(/\[\s*'([^']+)'/);
        if (!first || !PERSONAL_ENDPOINT.test(first[1])) continue;
        keysChecked += 1;
        expect({ path, literal, scoped: CARRIES_VIEWER.test(literal) })
          .toEqual({ path, literal, scoped: true });
      }
    }
    expect(keysChecked).toBeGreaterThanOrEqual(3);
  });

  it('41. every comp off key declaration carries the viewer', () => {
    const api = readFileSync(
      resolve(__dirname, `${SLICE_API}/comp-off-requests-api.ts`), 'utf8',
    );
    // Checked declaration by declaration. A whole-file assertion passes while
    // one key out of five has lost the viewer.
    for (const key of ['enabled', 'credits', 'myRequests', 'awaitingMe', 'forEmployee']) {
      const at = api.indexOf(`${key}: (`);
      expect(at).toBeGreaterThan(-1);
      const declaration = api.slice(at, api.indexOf('as const', at));
      expect(declaration).toContain("userId ?? 'anonymous'");
    }
  });

  it('42. EVERY PERSONAL READ WAITS FOR THE VIEWER TO RESOLVE', () => {
    // Not merely keyed — gated. Without this the first render fires with an
    // anonymous key, and the previous viewer's data is what fills it.
    //
    // Each useQuery block is examined on its own. Matching `queryKey:` across
    // the whole file counted invalidateQueries calls as reads, which made a
    // correctly gated component look under-gated — a guard failing for a
    // reason that was not true.
    const PERSONAL = /queryKey:\s*(compOffKeys\.\w+\(|\[\s*'my-leave-balance')/;
    // The gate is whatever expression `enabled:` is given, and it counts only
    // if it actually depends on who is looking. Listing the accepted spellings
    // instead — Boolean(...), !!user, identityResolved — made the guard fail on
    // a query that was correctly gated in a form the list did not happen to
    // include, which is a guard reporting a defect that is not there.
    const gateOf = (block: string): string | null => {
      const found = block.match(/enabled:\s*([^,\n]+)/);
      return found ? found[1].trim() : null;
    };
    const dependsOnViewer = (expression: string | null) =>
      Boolean(expression) && /\b(user|viewerId|identityResolved)\b/.test(expression as string);

    let readsChecked = 0;
    for (const { path, code } of sources()) {
      const blocks = code.split('useQuery({').slice(1);
      for (const rest of blocks) {
        const block = rest.slice(0, rest.indexOf('})'));
        if (!PERSONAL.test(block)) continue;
        readsChecked += 1;
        const gate = gateOf(block);
        expect({ path, block, gate, gated: dependsOnViewer(gate) })
          .toEqual({ path, block, gate, gated: true });
      }
    }
    // The loop must have had something to examine.
    expect(readsChecked).toBeGreaterThanOrEqual(6);
  });

  it('43. and nothing opts out by hardcoding the gate open', () => {
    for (const { path, code } of sources()) {
      expect({ path, open: /enabled:\s*true/.test(code) }).toEqual({ path, open: false });
    }
  });

  it('44. INVALIDATION TARGETS THE SCOPED KEYS, not a legacy bare one', () => {
    // An invalidation naming a key nothing writes under is a line that looks
    // like it refreshes the screen and never does.
    for (const { path, code } of sources()) {
      const calls = code.match(/invalidateQueries\(\{\s*queryKey:\s*[^}]*\}/g) ?? [];
      for (const call of calls) {
        if (!/comp-?off/i.test(call)) continue;
        expect({ path, call, scoped: /compOffKeys\.\w+\(/.test(call) })
          .toEqual({ path, call, scoped: true });
      }
    }
  });
});
