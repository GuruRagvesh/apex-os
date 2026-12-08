/**
 * Moves one entry of a list to where another entry stands (drag-and-drop reordering of the leads table's columns and the
 * lead page's tabs). Returns the same list when either key is missing or they are the same.
 */
export function moveByKey<T>(list: readonly T[], keyOf: (item: T) => string, fromKey: string, toKey: string): T[] {
  const from = list.findIndex((item) => keyOf(item) === fromKey);
  const to = list.findIndex((item) => keyOf(item) === toKey);
  if (from < 0 || to < 0 || from === to) return list as T[];
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
