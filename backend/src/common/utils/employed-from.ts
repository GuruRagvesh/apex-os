/**
 * The first day a person worked here. `joiningDate` is the day they joined as an
 * employee; someone who was an intern first started on `internshipStartedOn`.
 * Use this to ask "were they here on that day?", never `joiningDate` alone.
 */
export function employedFrom(person: { joiningDate: Date | null; internshipStartedOn?: Date | null }): Date | null {
  const { joiningDate, internshipStartedOn } = person;
  return joiningDate && internshipStartedOn && internshipStartedOn < joiningDate ? internshipStartedOn : joiningDate;
}
