import { employedFrom } from '../../src/common/utils/employed-from';

describe('employedFrom', () => {
  const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
  it('is the internship date for someone who was an intern first', () =>
    expect(employedFrom({ joiningDate: d('2026-11-01'), internshipStartedOn: d('2026-04-13') })).toEqual(d('2026-04-13')));
  it('is the joining date for everyone else', () => {
    expect(employedFrom({ joiningDate: d('2026-11-01'), internshipStartedOn: null })).toEqual(d('2026-11-01'));
    expect(employedFrom({ joiningDate: d('2026-04-13'), internshipStartedOn: d('2026-04-13') })).toEqual(d('2026-04-13'));
    expect(employedFrom({ joiningDate: null, internshipStartedOn: d('2026-04-13') })).toBeNull();
  });
});
