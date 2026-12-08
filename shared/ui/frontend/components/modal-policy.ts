'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const subscribeToBrowser = () => () => undefined;
const getBrowserSnapshot = () => true;
const getServerSnapshot = () => false;
let bodyScrollLocks = 0;
let bodyOverflowBeforeModal = '';
const modalDismissStack: symbol[] = [];

/** A hydration-safe body portal with nest-safe background scroll locking. */
export function ModalPortal({ children }: { children: ReactNode }) {
  const mounted = useSyncExternalStore(subscribeToBrowser, getBrowserSnapshot, getServerSnapshot);
  useEffect(() => {
    if (!mounted) return;
    if (bodyScrollLocks === 0) bodyOverflowBeforeModal = document.body.style.overflow;
    bodyScrollLocks += 1;
    document.body.style.overflow = 'hidden';
    return () => {
      bodyScrollLocks = Math.max(0, bodyScrollLocks - 1);
      if (bodyScrollLocks === 0) document.body.style.overflow = bodyOverflowBeforeModal;
    };
  }, [mounted]);
  return mounted ? createPortal(children, document.body) : null;
}

/**
 * The interaction contract for an Apex modal. This is deliberately semantic:
 * callers choose the kind of interruption instead of independently wiring
 * backdrop and Escape handlers on every screen.
 */
export type ModalDismissPolicy = 'informational' | 'data-entry' | 'confirmation' | 'blocking';
export type ModalDismissSource = 'backdrop' | 'escape' | 'close-button' | 'cancel';

export function canDismissModal(policy: ModalDismissPolicy, source: ModalDismissSource, busy = false): boolean {
  if (busy || policy === 'blocking') return false;
  if (source === 'close-button' || source === 'cancel') return true;
  if (policy === 'informational') return true;
  return policy === 'confirmation' && source === 'escape';
}

export function useModalDismissPolicy({
  policy,
  onClose,
  busy = false,
}: {
  policy: ModalDismissPolicy;
  onClose: () => void;
  busy?: boolean;
}) {
  const requestDismiss = useCallback((source: ModalDismissSource) => {
    if (!canDismissModal(policy, source, busy)) return false;
    onClose();
    return true;
  }, [busy, onClose, policy]);
  const modalId = useRef(Symbol('apex-modal'));
  const requestDismissRef = useRef(requestDismiss);
  useEffect(() => { requestDismissRef.current = requestDismiss; }, [requestDismiss]);

  useEffect(() => {
    const id = modalId.current;
    modalDismissStack.push(id);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modalDismissStack.at(-1) !== id) return;
      // A nested confirmation owns Escape while it is open.
      if (document.querySelector('[role="alertdialog"]')) return;
      if (requestDismissRef.current('escape')) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const index = modalDismissStack.lastIndexOf(id);
      if (index >= 0) modalDismissStack.splice(index, 1);
    };
  }, []);

  const onBackdropMouseDown = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    if (event.target === event.currentTarget) requestDismiss('backdrop');
  }, [requestDismiss]);

  return { requestDismiss, onBackdropMouseDown };
}

const FOCUSABLE = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Shared focus containment and focus restoration for non-native dialog shells. */
export function useModalFocusTrap<T extends HTMLElement>(active = true) {
  const dialogRef = useRef<T>(null);

  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let frame = 0;
    let attempts = 0;
    const focusDialog = () => {
      const dialog = dialogRef.current;
      if (!dialog) {
        if (attempts++ < 2) frame = window.requestAnimationFrame(focusDialog);
        return;
      }
      if (dialog.contains(document.activeElement)) return;
      const first = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
        .find(element => element.getClientRects().length > 0);
      (first ?? dialog).focus();
    };
    frame = window.requestAnimationFrame(focusDialog);
    return () => {
      window.cancelAnimationFrame(frame);
      if (previous?.isConnected) previous.focus();
    };
  }, [active]);

  const onDialogKeyDown = useCallback((event: ReactKeyboardEvent<T>) => {
    if (event.key !== 'Tab') return;
    const dialog = event.currentTarget;
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter(element => element.getClientRects().length > 0);
    const first = controls[0];
    const last = controls.at(-1);
    if (!first || !last) {
      event.preventDefault();
      dialog.focus();
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }, []);

  return { dialogRef, onDialogKeyDown };
}
