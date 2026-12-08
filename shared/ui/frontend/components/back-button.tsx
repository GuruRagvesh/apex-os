'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

/**
 * The one way back in Apex (canvas page 23, owner 2026-12-03): the "← Back to settings" look
 * from Settings › Hierarchy — blue outline, 32px, 12px corners, ArrowLeft 16, "Back to <place>".
 * It replaces every breadcrumb trail and every other back link. Give it `href` to go to a page,
 * or `onClick` to go back a step inside the same page.
 */
export function BackButton({
  to,
  href,
  onClick,
  className = '',
}: {
  /** The place, as people know it: "Tickets", "Users & Roles", "settings". */
  to: string;
  href?: string;
  onClick?: () => void;
  className?: string;
}) {
  const label = `Back to ${to}`;
  const content = (
    <>
      <ArrowLeft size={16} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0 truncate">{label}</span>
    </>
  );
  const classes = `apex-back-btn ${className}`.trim();
  if (href) {
    return (
      <Link href={href} className={classes} title={label}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} className={classes} title={label}>
      {content}
    </button>
  );
}
