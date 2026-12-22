"use client";

import tokens from "../styles/tokens.module.css";
import shell from "../styles/shell.module.css";

/**
 * The CRM's theme tokens for a page opened without signing in (a shared report link, 22 Dec 2026): light theme, Green, no CRM
 * sidebar, bar or access gate. Only the page inside decides what it shows.
 */
export default function SalesCrmPublicRoot({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${tokens.salesCrmRoot} ${shell["root--embedded"]} apex-green-section`} data-salescrm-theme="light" data-salescrm-root="" data-salescrm-layout="embedded" style={{ minHeight: "100vh", padding: "24px clamp(12px, 3vw, 40px)" }}>
      {children}
    </div>
  );
}
