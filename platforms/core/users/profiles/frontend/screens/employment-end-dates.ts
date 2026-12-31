// Owner, 9 Dec 2026: HR enters probation and contract/internship end dates per
// person. No automatic default; until entered they read "Not recorded".
// The server checks the same rule; this lets the form say so before saving.
const day = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 10) : '');

/** The message to show when an end date is not after the joining date, else null. */
export function endDateProblem(form: { joiningDate?: unknown; probationEndsOn?: unknown; contractEndsOn?: unknown; internshipStartedOn?: unknown; lastWorkingDate?: unknown }): string | null {
  const joined = day(form.joiningDate);
  if (!joined) return null;
  const probation = day(form.probationEndsOn);
  if (probation && probation <= joined) return 'Probation end date must be after the joining date.';
  const contract = day(form.contractEndsOn);
  if (contract && contract <= joined) return 'Contract end date must be after the joining date.';
  const intern = day(form.internshipStartedOn);
  if (intern && intern > joined) return 'Internship start date cannot be after the joining date.';
  const left = day(form.lastWorkingDate);
  if (left && left < joined) return 'Last working day cannot be before the joining date.';
  return null;
}
