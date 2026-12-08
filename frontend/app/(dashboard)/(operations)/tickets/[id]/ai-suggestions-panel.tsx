'use client';

// Removed from the ticket details page on the owner's request (2026-11-24 redesign).
// Kept here unchanged, not rendered anywhere, so it can be put back by importing it.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { aiApi } from '@/lib/api';
import { Sparkles, ChevronDown, ChevronUp, Loader2, Lightbulb, UserCheck, Hourglass } from 'lucide-react';

// ─── AI Suggestions panel ────────────────────────────────────────────────────
export function AiSuggestionsPanel({ ticketId }: { ticketId: string }) {
  const [open, setOpen] = useState(false);
  const [fetched, setFetched] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['ai-suggestions', ticketId],
    queryFn: () => aiApi.ticketSuggestions(ticketId) as Promise<{
      nextAction?: string;
      suggestedAssignee?: string;
      estimatedTime?: string;
      result?: string;
      disabled?: boolean;
    }>,
    enabled: false, // only fetch on demand
    staleTime: 10 * 60 * 1000,
  });
  const aiDisabled = data?.disabled === true;

  const handleToggle = () => {
    if (!open && !fetched) {
      refetch();
      setFetched(true);
    }
    setOpen((v) => !v);
  };

  const rows = [
    { icon: <Lightbulb size={14} className="text-amber-500" />, label: 'Next Action', value: data?.nextAction },
    { icon: <UserCheck size={14} className="text-indigo-500" />, label: 'Suggested Assignee', value: data?.suggestedAssignee },
    { icon: <Hourglass size={14} className="text-emerald-500" />, label: 'Estimated Time', value: data?.estimatedTime },
  ];

  return (
    <div className="apex-card overflow-hidden">
      {/* Header — always visible */}
      <button
        onClick={handleToggle}
        className="w-full flex items-center justify-between px-4 py-3 transition-colors"
        onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)')}
        onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
      >
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md flex items-center justify-center"
            style={{ background: 'linear-gradient(135deg,#1e40af,#4f46e5)' }}>
            <Sparkles size={12} className="text-white" />
          </div>
          <span className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>AI Suggestions</span>
          <span
            className="text-[10px] font-medium px-1.5 py-0.5 rounded"
            style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent)' }}
          >
            GPT-4o mini
          </span>
        </div>
        {open
          ? <ChevronUp size={15} style={{ color: 'var(--text-tertiary)' }} />
          : <ChevronDown size={15} style={{ color: 'var(--text-tertiary)' }} />}
      </button>

      {/* Collapsible body */}
      {open && (
        <div className="px-4 pb-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          {isLoading && (
            <div className="flex items-center gap-2 py-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 size={16} className="animate-spin text-indigo-400" />
              Analysing ticket with AI…
            </div>
          )}
          {error && !aiDisabled && (
            <p className="py-3 text-xs text-red-500">
              Failed to load suggestions. Please try again later.
            </p>
          )}
          {aiDisabled && (
            <div className="flex flex-col items-center justify-center py-6 gap-2 text-center">
              <Sparkles size={20} style={{ color: 'var(--text-tertiary)' }} />
              <p className="text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>AI suggestions coming soon</p>
              <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>Smart next-action, assignee and time-estimate suggestions will appear here.</p>
            </div>
          )}
          {data && !aiDisabled && (
            <div className="pt-3 space-y-3">
              {rows.map((row) => (
                <div key={row.label} className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex-shrink-0">{row.icon}</div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-tertiary)' }}>{row.label}</p>
                    <p className="text-sm mt-0.5" style={{ color: 'var(--text-secondary)' }}>{row.value}</p>
                  </div>
                </div>
              ))}
              <button
                onClick={() => { setFetched(false); refetch(); }}
                className="text-xs text-indigo-500 hover:text-indigo-700 mt-1"
              >
                ↺ Refresh suggestions
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
