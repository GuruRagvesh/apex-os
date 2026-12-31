import type { ReactNode } from 'react';
import { BTN_TEXT, Spinner } from '../screens/project-ui';

/** Loading, failed (with Retry) or the content of a tab. */
export function TabState({ query, what, children }: { query: { isPending: boolean; isError: boolean; refetch: () => unknown }; what: string; children: () => ReactNode }) {
  if (query.isPending) return <Spinner label={`Loading ${what}`} />;
  if (query.isError) {
    return (
      <div className="py-8 text-center" role="alert">
        <p className="m-0 mb-2 text-[14px] text-[var(--text-secondary)]">The {what} could not be loaded.</p>
        <button type="button" onClick={() => query.refetch()} className={BTN_TEXT}>Retry</button>
      </div>
    );
  }
  return <>{children()}</>;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="m-0 py-8 text-center text-[14px] text-[var(--text-secondary)]">{children}</p>;
