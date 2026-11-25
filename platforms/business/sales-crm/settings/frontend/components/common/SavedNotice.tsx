"use client";

import { useEffect, useRef } from "react";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/**
 * The success message after a save. It takes focus when it appears: the Save button that opened the reason dialog is
 * disabled once nothing is left to save, so focus would otherwise fall back to the page body.
 */
export default function SavedNotice({ message }: { message: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) ref.current?.focus();
  }, [message]);
  if (!message) return null;
  return <p ref={ref} tabIndex={-1} role="status" className={`${ui["ui-notice"]} ${ui["ui-notice-success"]}`}>{message}</p>;
}
