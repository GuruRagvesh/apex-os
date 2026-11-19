'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BarChart3 } from 'lucide-react';

export type VisualCardState = 'ready' | 'loading' | 'empty' | 'error';

export interface VisualCardHead {
  /** Position on the page, shown in the small circle. */
  n?: number;
  /** A question. */
  title: string;
  subtitle?: string;
  /** Right side of the header: a link or a small control. */
  aside?: ReactNode;
}

export interface VisualCardProps extends VisualCardHead {
  state?: VisualCardState;
  emptyText?: string;
  children?: ReactNode;
}

const STATE_TEXT: Record<Exclude<VisualCardState, 'ready'>, string> = {
  loading: 'Loading',
  empty: 'Nothing to show for this period',
  error: 'This part could not be shown',
};

/** A card whose title is a question. Holds its own loading, empty and error states at normal height. */
export function VisualCard({ n, title, subtitle, aside, state = 'ready', emptyText, children }: VisualCardProps) {
  return (
    <section className="h-full min-w-0 rounded-card border border-[var(--section-border)] bg-[var(--surface-card)] p-5 shadow-[var(--shadow-card)]">
      <header className="mb-4 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="flex items-start text-md font-bold text-apex-text">
            {n != null && (
              <span className="mr-2 mt-px inline-grid h-5 w-5 flex-none place-items-center rounded-full bg-[var(--bg-tertiary)] text-caption font-bold text-apex-muted">
                {n}
              </span>
            )}
            <span>{title}</span>
          </h3>
          {subtitle && <p className={`mt-1 text-xs text-apex-muted ${n != null ? 'ml-7' : ''}`}>{subtitle}</p>}
        </div>
        {aside && state === 'ready' && <div className="flex-none">{aside}</div>}
      </header>
      {state === 'ready' ? (
        children
      ) : (
        <div className="grid min-h-[200px] place-items-center" aria-busy={state === 'loading'}>
          {state === 'loading' ? (
            <div className="w-full space-y-3" aria-label="Loading">
              <span className="apex-skeleton block h-4 w-2/3 rounded-control" />
              <span className="apex-skeleton block h-4 w-full rounded-control" />
              <span className="apex-skeleton block h-4 w-5/6 rounded-control" />
              <span className="apex-skeleton block h-4 w-1/2 rounded-control" />
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 text-center">
              <BarChart3 size={20} className="text-[var(--text-tertiary)]" aria-hidden="true" />
              <p className="text-sm font-semibold text-apex-text">{state === 'empty' ? emptyText ?? STATE_TEXT.empty : STATE_TEXT.error}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

class CardBoundary extends Component<{ head: VisualCardHead; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Insights card failed', error, info.componentStack);
  }

  render() {
    if (this.state.failed) return <VisualCard {...this.props.head} state="error" />;
    return this.props.children;
  }
}

function CardBody({ head, ready, emptyText, render }: { head: VisualCardHead; ready: boolean; emptyText?: string; render: () => ReactNode }) {
  if (!ready) return <VisualCard {...head} state="loading" />;
  const body = render();
  if (body == null || body === false) return <VisualCard {...head} state="empty" emptyText={emptyText} />;
  return <VisualCard {...head}>{body}</VisualCard>;
}

export interface InsightsCardProps extends VisualCardHead {
  /** False while the page's one request is still loading. */
  ready: boolean;
  emptyText?: string;
  /** Builds the body. Return null for the empty state. Runs inside an error boundary. */
  children: () => ReactNode;
}

/** A VisualCard whose body cannot take the page down: a failure shows only in this card. */
export function InsightsCard({ ready, emptyText, children, ...head }: InsightsCardProps) {
  return (
    <CardBoundary head={head}>
      <CardBody head={head} ready={ready} emptyText={emptyText} render={children} />
    </CardBoundary>
  );
}
