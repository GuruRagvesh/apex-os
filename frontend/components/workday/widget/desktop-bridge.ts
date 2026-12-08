/**
 * What the Apex OS desktop app gives the widget page it shows: a few calls to
 * its own window. It is present only inside that app (see desktop/preload.js);
 * an ordinary browser has none of it.
 */
export interface DesktopBridge {
  /** Sizes the see-through window to the widget. */
  fit(width: number, height: number): void;
  /** Moves the see-through window, in screen pixels, while the person drags the widget. */
  moveTo(x: number, y: number): void;
  /** Hides the widget to the tray or menu bar; the app keeps running. */
  hide(): void;
  /** Opens the Apex sign-in window; the widget reloads once signed in. */
  signIn(): void;
}

export function desktopBridge(): DesktopBridge | undefined {
  return typeof window === 'undefined' ? undefined : (window as Window & { apexDesktop?: DesktopBridge }).apexDesktop;
}
