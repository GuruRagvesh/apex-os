import { useEffect, useRef } from 'react';
import { io, Socket } from 'socket.io-client';

const SOCKET_URL =
  (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001').replace(/\/api\/?$/, '');

export interface SocketEvents {
  onTicketCreated?: (data: { ticket: any }) => void;
  onTicketStatusChanged?: (data: { ticketId: string; newStatus: string; updatedBy: string }) => void;
  onNotificationNew?: (data: { notification: any }) => void;
  onLeaveStatusChanged?: (data: { leaveId: string; status: string }) => void;
  /** A workday reminder is due, or has re-delivered. Envelope: { reminder }. */
  onWorkdayReminder?: (data: { reminder: any }) => void;
  /** Another device resolved a reminder. Not emitted by the server today --
   * see workday-reminder.service.ts, which owns that decision -- but wired
   * here so a listener does not silently miss it the day it is. */
  onWorkdayReminderResolved?: (data: { reminderId: string; action: string }) => void;
}

export function useSocket(events: SocketEvents = {}) {
  const socketRef = useRef<Socket | null>(null);
  // Keep a stable ref to the latest callbacks so we don't re-subscribe on every render
  const eventsRef = useRef<SocketEvents>(events);
  eventsRef.current = events;

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('apex_token') : null;
    if (!token) return;

    const socket = io(SOCKET_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
    });

    socketRef.current = socket;

    socket.on('ticket:created', (data) => eventsRef.current.onTicketCreated?.(data));
    socket.on('ticket:status_changed', (data) => eventsRef.current.onTicketStatusChanged?.(data));
    socket.on('notification:new', (data) => eventsRef.current.onNotificationNew?.(data));
    socket.on('leave:status_changed', (data) => eventsRef.current.onLeaveStatusChanged?.(data));
    socket.on('workday:reminder', (data) => eventsRef.current.onWorkdayReminder?.(data));
    socket.on('workday:reminder_resolved', (data) => eventsRef.current.onWorkdayReminderResolved?.(data));

    socket.on('connect_error', (err) => {
      console.debug('[Socket] connection error:', err.message);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []); // intentionally empty — token won't change without a page reload

  return socketRef.current;
}
