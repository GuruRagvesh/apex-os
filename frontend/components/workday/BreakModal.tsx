'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { workdayApi } from '@/lib/api';
import toast from 'react-hot-toast';
import { Coffee } from 'lucide-react';
import { ModalPortal } from '../ui/ModalPortal';
import { useDesktopNotifications } from '@/hooks/useDesktopNotifications';
import { enablePushNotifications } from '@/lib/push-notifications';

const BREAK_TYPES = [
  { type: 'TEA', label: 'Tea Break' },
  { type: 'LUNCH', label: 'Lunch Break' },
  { type: 'RESTROOM', label: 'Restroom' },
  { type: 'PERSONAL', label: 'Personal' },
  { type: 'POWER_CUT', label: 'Connection Issue' },
  { type: 'OTHER', label: 'Other' },
];

const DURATIONS = [
  { label: '15 min', value: 15 },
  { label: '30 min', value: 30 },
  { label: '45 min', value: 45 },
  { label: '1 hour', value: 60 },
];

interface Props {
  onClose: () => void;
  onBreakStarted: () => void;
  initialBreakType?: string;
}

export function BreakModal({ onClose, onBreakStarted, initialBreakType = '' }: Props) {
  const queryClient = useQueryClient();
  const { permission, isSupported, requestPermission } = useDesktopNotifications();
  const [breakType, setBreakType] = useState(initialBreakType);
  const [duration, setDuration] = useState<number | null>(null);
  const [customDuration, setCustomDuration] = useState('');
  const [showCustomDuration, setShowCustomDuration] = useState(false);
  const [other, setOther] = useState('');
  const [loading, setLoading] = useState(false);

  const effectiveDuration = showCustomDuration
    ? (customDuration ? parseInt(customDuration) : null)
    : duration;

  const enableReminder = async () => {
    const result = await requestPermission();
    if (result === 'granted') {
      const pushResult = await enablePushNotifications();
      if (pushResult === 'enabled') toast.success('Break reminders enabled on this device');
      else if (pushResult === 'unconfigured') toast.error('Server push is not configured yet');
      else toast('An in-app reminder will appear while Apex OS is open.');
    }
    else if (result === 'denied') toast.error('Notifications are blocked in your browser settings');
    else toast('Desktop notifications are not supported here. An in-app reminder will still appear.');
  };

  const handleStart = async () => {
    if (!breakType) { toast.error('Select a break type'); return; }
    setLoading(true);
    try {
      await workdayApi.startBreak({ breakType, estimatedMinutes: effectiveDuration ?? undefined, ...(breakType === 'OTHER' && other.trim() && { note: other.trim() }) });
      toast.success('Break started');
      onBreakStarted();
    } catch (err: any) { 
      toast.error(err?.message || 'Failed to start break'); 
      queryClient.invalidateQueries({ queryKey: ['workday-today'] });
    }
    finally { setLoading(false); }
  };

  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
    >
      <div
        className="apex-scale-in w-full max-w-sm rounded-[20px] shadow-2xl overflow-hidden"
        style={{ backgroundColor: 'var(--nm-box, white)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Dark navy header */}
        <div
          className="px-6 py-5 flex items-center gap-3 border-b border-[var(--nm-line,#E3E7EE)]"
          style={{ backgroundColor: 'var(--nm-box, #ffffff)' }}
        >
          <span
            className="apex-pulse-dot w-2.5 h-2.5 rounded-full flex-shrink-0"
            style={{ backgroundColor: 'var(--accent)' }}
          />
          <div className="flex items-center justify-center flex-shrink-0"
            style={{ color: 'var(--accent)' }}>
            <Coffee size={20} strokeWidth={1.8} />
          </div>
          <div className="flex-1">
            <h2 className="text-xl font-bold text-[var(--nm-text,#0A1B42)]">Start a Break</h2>
            <p className="text-xs text-[var(--nm-grey,#646C7C)] mt-0.5">Choose break type and duration</p>
          </div>
          <button
            onClick={onClose}
            className="w-10 h-10 rounded-xl border border-[var(--nm-line,#E3E7EE)] flex items-center justify-center text-[var(--nm-grey,#646C7C)] hover:text-[var(--nm-text,#0A1B42)] transition-colors"
            aria-label="Close"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M12 4L4 12M4 4l8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
            </svg>
          </button>
        </div>

        {/* White body */}
        <div className="bg-white px-6 py-5">
          {/* Break type grid */}
          <div className="grid grid-cols-2 gap-2 mb-4">
            {BREAK_TYPES.map((bt) => (
              <button
                key={bt.type}
                onClick={() => setBreakType(bt.type)}
                className="px-3 py-2.5 rounded-xl text-sm text-left transition-all border font-medium"
                style={breakType === bt.type ? {
                  backgroundColor: 'var(--accent-subtle)',
                  borderColor: 'var(--accent)',
                  color: 'var(--accent)',
                } : {
                  backgroundColor: 'var(--nm-inn, #F8FAFC)',
                  borderColor: 'var(--nm-line, #E2E8F0)',
                  color: 'var(--nm-grey, #475569)',
                }}
              >
                {bt.label}
              </button>
            ))}
          </div>

          {breakType === 'OTHER' && (
            <label className="mb-4 block text-xs font-semibold text-[var(--nm-text,#0A1B42)]">What is it for? <span className="font-normal text-[var(--nm-grey,#646C7C)]">(optional)</span>
              <input value={other} maxLength={120} autoFocus onChange={(e) => setOther(e.target.value)} placeholder="e.g. Bank work"
                className="mt-1.5 w-full px-3 py-2 text-sm font-normal border border-slate-200 rounded-xl bg-slate-50 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] focus:border-[var(--accent)]" />
            </label>
          )}

          {/* Duration chips */}
          {breakType && (
            <div className="mb-2">
              <p className="text-xs text-slate-400 mb-2 font-mono uppercase tracking-wider">Estimated duration (optional)</p>
              <div className="flex gap-2 flex-wrap">
                {DURATIONS.map((d) => (
                  <button
                    key={d.value}
                    onClick={() => { setDuration(duration === d.value ? null : d.value); setShowCustomDuration(false); }}
                    className="px-3 py-1.5 rounded-lg text-xs border transition-all font-semibold"
                    style={!showCustomDuration && duration === d.value ? {
                      backgroundColor: 'var(--accent-subtle)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent)',
                    } : {
                      backgroundColor: 'var(--nm-inn, #F8FAFC)',
                      borderColor: 'var(--nm-line, #E2E8F0)',
                      color: 'var(--nm-grey, #64748B)',
                    }}
                  >
                    {d.label}
                  </button>
                ))}
                <button
                  onClick={() => { setShowCustomDuration(!showCustomDuration); setDuration(null); }}
                  className="px-3 py-1.5 rounded-lg text-xs border transition-all font-semibold"
                  style={showCustomDuration ? {
                    backgroundColor: 'var(--accent-subtle)',
                    borderColor: 'var(--accent)',
                    color: 'var(--accent)',
                  } : {
                    backgroundColor: 'var(--nm-inn, #F8FAFC)',
                    borderColor: 'var(--nm-line, #E2E8F0)',
                    color: 'var(--nm-grey, #64748B)',
                  }}
                >
                  Custom
                </button>
              </div>
              {showCustomDuration && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    value={customDuration}
                    onChange={(e) => setCustomDuration(e.target.value)}
                    placeholder="Minutes..."
                    autoFocus
                    className="w-28 px-3 py-2 text-sm border border-slate-200 rounded-xl bg-slate-50 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--accent)_25%,transparent)] focus:border-[var(--accent)]"
                  />
                  <span className="text-xs text-slate-400">min</span>
                </div>
              )}
              {effectiveDuration && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {permission === 'granted' ? (
                    <p className="text-xs text-emerald-700">
                      System reminder enabled. With server push configured, this device can be alerted while Apex OS is in the background.
                    </p>
                  ) : permission === 'default' && isSupported ? (
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-slate-600">Enable a desktop alert for the end of this planned break.</p>
                      <button
                        type="button"
                        onClick={enableReminder}
                        className="flex-shrink-0 rounded-lg border border-[var(--nm-line,#E3E7EE)] bg-white px-3 py-1.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-subtle)]"
                      >
                        Enable reminder
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-amber-700">
                      A reminder will appear inside Apex OS. For a system notification, allow notifications in your browser settings.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="bg-slate-50 border-t border-slate-200 px-6 py-4 flex items-center justify-end gap-2 rounded-b-3xl"
        >
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleStart}
            disabled={loading || !breakType}
            className="px-5 py-2 text-sm font-semibold text-white rounded-xl transition-colors disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)' }}
            onMouseEnter={(e) => { if (!loading && breakType) (e.currentTarget.style.backgroundColor = 'var(--accent-hover)'); }}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'var(--accent)')}
          >
            {loading ? 'Starting...' : 'Start Break'}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}
