/**
 * How a trainer's daily rate reads, from what the SERVER said about this person. The browser never decides visibility (no role,
 * action or ownership logic here): the server sends `canViewRate` and returns the rate only when it is true.
 *
 * - `canViewRate: false`                       -> "hidden"       (withheld from this person; a rate is never sent)
 * - `canViewRate: true`, `dailyRate: null`      -> "not-recorded" (this person may see rates; none has been entered)
 * - `canViewRate: true`, `dailyRate: "1500.00"` -> "value"
 *
 * A response from a server that predates the flag (`canViewRate` absent) keeps the old reading: null is "hidden".
 */
export type TrainerRateKind = "hidden" | "not-recorded" | "value";

export function trainerRateKind(canViewRate: boolean | undefined, dailyRate: string | null | undefined): TrainerRateKind {
  if (canViewRate === false) return "hidden";
  if (dailyRate === null || dailyRate === undefined) return canViewRate === true ? "not-recorded" : "hidden";
  return "value";
}
