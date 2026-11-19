import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { onSocketReconnect } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';

const SOCKET_URL =
  (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/api\/?$/, '');

/**
 * `sales-crm:changed`: a refresh hint, never data. Only these five fields can reach a callback; anything else the
 * server (or a forged event) adds is dropped here. `n` is the Apex notification id when this tab's user is a recipient.
 */
export interface SalesCrmChangedEnvelope {
  v: 1;
  id: string;
  n: string | null;
  t: string[];
  p: 0 | 1;
}

/** `sales-crm:access-changed`: the signed-in user's Sales CRM access was re-evaluated; re-read it. */
export interface SalesCrmAccessChangedEnvelope {
  v: 1;
}

export interface SocketEvents {
  onTicketCreated?: (data: { ticket: any }) => void;
  onTicketStatusChanged?: (data: { ticketId: string; newStatus: string; updatedBy: string }) => void;
  onNotificationNew?: (data: { notification: any }) => void;
  onLeaveStatusChanged?: (data: { leaveId: string; status: string }) => void;
  /** WP-20: receives the validated envelope only. Handling (query invalidation, session guard) belongs to the Sales CRM layout. */
  onSalesCrmChanged?: (envelope: SalesCrmChangedEnvelope) => void;
  onSalesCrmAccessChanged?: (envelope: SalesCrmAccessChangedEnvelope) => void;
  /** The transport reconnected after a drop. Carries nothing; the Sales CRM layout uses it to recover missed events. */
  onSocketReconnected?: () => void;
}

/** The only envelope version this client understands; any other value is dropped, never guessed at. */
const PROTOCOL_VERSION = 1;
const MAX_TOPICS = 32;
const MAX_STRING = 100;
const isShortString = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_STRING;

/** Builds the envelope from known fields with the right types, or null when the payload is not one. */
export function parseSalesCrmChanged(data: unknown): SalesCrmChangedEnvelope | null {
  const raw = data as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object') return null;
  const { v, id, n, t, p } = raw;
  if (v !== PROTOCOL_VERSION || !isShortString(id)) return null;
  if (n !== null && !isShortString(n)) return null;
  if (!Array.isArray(t) || t.length > MAX_TOPICS || !t.every(isShortString)) return null;
  if (p !== 0 && p !== 1) return null;
  return { v: PROTOCOL_VERSION, id, n: n as string | null, t: [...(t as string[])], p };
}

export function parseSalesCrmAccessChanged(data: unknown): SalesCrmAccessChangedEnvelope | null {
  const raw = data as Record<string, unknown> | null;
  if (!raw || typeof raw !== 'object' || raw.v !== PROTOCOL_VERSION) return null;
  return { v: PROTOCOL_VERSION };
}

/**
 * One socket per caller, bound to the signed-in account. The socket is replaced when the token or the user id
 * changes (logout, login, account switch) and is not touched by ordinary re-renders. Every handler is dropped with the
 * socket and ignores anything that arrives after it was retired, so an event from the old account's socket can never
 * reach the new account's session.
 */
export function useSocket(events: SocketEvents = {}): void {
  // The latest callbacks, so a new function identity never re-subscribes or reconnects. Updated in an effect (not during
  // render) and declared before the lifecycle effect, so it is current before any socket exists.
  const eventsRef = useRef<SocketEvents>({});
  useEffect(() => { eventsRef.current = events; });
  const queryClient = useQueryClient();
  const storeToken = useAuthStore((state) => state.token);
  const userId = useAuthStore((state) => state.user?.id ?? null);

  useEffect(() => {
    const token = storeToken || (typeof window !== 'undefined' ? localStorage.getItem('apex_token') : null);
    if (!token) return;

    const socket = io(SOCKET_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
      // Keep trying with capped backoff. A cap of 5 attempts (~10 s) meant a
      // short backend restart ended live updates until the page was reloaded.
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 30000,
    });

    // Set when this socket is retired. A late event from it is ignored even if the transport delivers one.
    let retired = false;
    const live = <T,>(handle: (data: T) => void) => (data: T) => { if (!retired) handle(data); };

    socket.on('ticket:created', live((data: any) => eventsRef.current.onTicketCreated?.(data)));
    socket.on('ticket:status_changed', live((data: any) => eventsRef.current.onTicketStatusChanged?.(data)));
    socket.on('notification:new', live((data: any) => eventsRef.current.onNotificationNew?.(data)));
    socket.on('leave:status_changed', live((data: any) => eventsRef.current.onLeaveStatusChanged?.(data)));
    socket.on('sales-crm:changed', live((data: unknown) => {
      const envelope = parseSalesCrmChanged(data);
      if (envelope) eventsRef.current.onSalesCrmChanged?.(envelope);
    }));
    socket.on('sales-crm:access-changed', live((data: unknown) => {
      const envelope = parseSalesCrmAccessChanged(data);
      if (envelope) eventsRef.current.onSalesCrmAccessChanged?.(envelope);
    }));

    socket.on('connect_error', (err) => {
      console.debug('[Socket] connection error:', err.message);
    });

    // The backend is reachable again: retry, once, the reads on screen that had
    // failed (their polling is backed off). Every useSocket() on the page
    // reports to one shared coordinator, so staggered reconnects of the
    // page's sockets start a single refetch, not one each.
    const onReconnect = () => {
      if (retired) return;
      void onSocketReconnect(queryClient);
      eventsRef.current.onSocketReconnected?.();
    };
    socket.io.on('reconnect', onReconnect);

    return () => {
      retired = true;
      socket.io.off('reconnect', onReconnect);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [queryClient, storeToken, userId]);
}
