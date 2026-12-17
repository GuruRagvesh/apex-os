/**
 * The CRM page root: where a menu or drawer with position: fixed is drawn, so it has the CRM's tokens and theme. Never the CRM buttons
 * in the Apex top bar: they carry the same theme attribute, but that bar's blur makes fixed elements inside it start at the bar, which
 * put the Leads row menu off the screen (17 Dec 2026). <body> only in an isolated render without a CRM root.
 */
export function crmRoot(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-salescrm-root]") ?? document.querySelector<HTMLElement>("[data-salescrm-theme]") ?? document.body;
}
