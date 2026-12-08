'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { workdayApi } from '@/lib/api';

/**
 * Call (owner, 8 Dec 2026): a break of type CALL that only records its start and end time.
 * No dialog and no planned length (so no break alarm); the pause screen shows "On a call"
 * with the usual button to resume work. Call details come later.
 */
export const CALL_BREAK_TYPE = 'CALL';

export function useStartCall(onStarted?: () => void) {
  const queryClient = useQueryClient();
  const [starting, setStarting] = useState(false);
  const startCall = async () => {
    if (starting) return;
    setStarting(true);
    try {
      await workdayApi.startBreak({ breakType: CALL_BREAK_TYPE });
      await queryClient.invalidateQueries({ queryKey: ['workday-today'] });
      onStarted?.();
    } catch (error: any) {
      toast.error(error?.message || 'The call could not be started');
    } finally {
      setStarting(false);
    }
  };
  return { startCall, starting };
}
