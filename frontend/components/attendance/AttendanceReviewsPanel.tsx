'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UnifiedReviewQueue } from './UnifiedReviewQueue';
import { getUnifiedReviewCounts } from './review-queue-api';
import { defaultQueueScope } from './review-queue-presentation';

/** The scope named in the address, if any; null lets the role decide. */
function requestedScope(): 'team' | 'company' | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const value = params.get('scope') ?? params.get('mode');
  if (value === 'company' || value === 'hr') return 'company';
  if (value === 'team') return 'team';
  return null;
}

/** The existing corrections surface, embedded inside Attendance Console. */
export function AttendanceReviewsPanel() {
  // null until someone picks a tab: HR and Admin then open on All pending.
  const [chosen, setChosen] = useState<'team' | 'company' | null>(requestedScope);
  const counts = useQuery({
    queryKey: ['unified-review-counts'],
    queryFn: getUnifiedReviewCounts,
    retry: false,
  });
  const canCompany = counts.data?.canViewCompany === true;
  const effective = defaultQueueScope(chosen, canCompany);

  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="tablist" aria-label="Correction queue scope">
        <button
          type="button"
          role="tab"
          aria-selected={effective === 'team'}
          onClick={() => setChosen('team')}
          className={effective === 'team' ? 'apex-btn apex-btn-primary' : 'apex-btn apex-btn-secondary'}
        >
          My team{counts.data ? ` (${counts.data.team})` : ''}
        </button>
        {canCompany && (
          <button
            type="button"
            role="tab"
            aria-selected={effective === 'company'}
            onClick={() => setChosen('company')}
            className={effective === 'company' ? 'apex-btn apex-btn-primary' : 'apex-btn apex-btn-secondary'}
          >
            All pending{counts.data?.company != null ? ` (${counts.data.company})` : ''}
          </button>
        )}
      </div>
      {/* Wait for the role before loading a list, so HR never sees the team list flash first. */}
      {counts.isLoading && chosen === null
        ? <div className="apex-card p-8 text-center apex-text-muted">Loading review requests…</div>
        : <UnifiedReviewQueue scope={effective} />}
    </div>
  );
}
