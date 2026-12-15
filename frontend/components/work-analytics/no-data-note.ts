// What a Work and Productivity or Team page says where its data would be, when
// it has none to show. "Loading…" only while a request is in flight and there is
// nothing current to show; an answer without data (an older backend answers
// state "not_built") is said in words, so a page never sits on "Loading…".

/** The parts of a react-query result this needs. */
type QueryState = { isFetching: boolean; isError: boolean; isPlaceholderData: boolean; data?: unknown };

export function noDataNote(page: string, q: QueryState, couldNotLoad = `Could not load ${page}. Try again later.`): string {
  if (q.isFetching && (q.isPlaceholderData || q.data === undefined)) return 'Loading…';
  if (q.isError) return couldNotLoad;
  return `${page} is not available on this server yet.`;
}
