"use client";

// Sales CRM — Settings workspace (WP-18). Every tab reads and writes the Apex backend; nothing is kept in the browser.
// Tabs are gated only by the person's evaluated Sales CRM actions (never by a role name); the server still authorizes
// every call. The standalone CRM's browser-only panels (local profile, backup, local import validators, local audit,
// integrations) are no longer mounted: Apex owns identity and backups, and imports live in Database.

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SalesCrmDatabase } from "@apex/sales-crm-database";
import { CrmHero, ForbiddenPanel, useAuth } from "@apex/sales-crm-shared";
import { useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import styles from "../styles/settings.module.css";
import { SETTINGS_ACTIONS } from "../lib/settings-ui";
import ConfigurationTab from "./configuration/ConfigurationTab";
import TemplatesTab from "./templates/TemplatesTab";

type TabId = "database" | "configuration" | "templates";
const TAB_IDS: readonly string[] = ["database", "configuration", "templates"];
const tabOf = (value: string | null | undefined): TabId | null => (value && TAB_IDS.includes(value) ? (value as TabId) : null);

// Owner 2026-12-17: no Profile, User Management, Role Permissions or Activity Logs here. Apex OS owns them: its profile and
// security settings, its users and roles, and its Activity log, which now shows every Sales CRM entry. Integrations left the same day.
const TABS: Array<{ id: TabId; label: string; action: string }> = [
  // Owner 2026-12-14: the Database tab (was "Import Data", a link out) is the master database itself, with its import, export,
  // add, edit and archive, on this page. It opens with the same action as the Database page.
  { id: "database", label: "Database", action: SETTINGS_ACTIONS.databaseView },
  { id: "configuration", label: "Advanced Configuration", action: SETTINGS_ACTIONS.manage },
  { id: "templates", label: "Communication Templates", action: SETTINGS_ACTIONS.manage },
];

/** An account switch remounts the workspace, so nothing from the previous person stays on screen or in its cache keys. */
export default function SalesCrmSettings() {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  return <SettingsWorkspace key={userId} userId={userId} />;
}

function SettingsWorkspace({ userId }: { userId: string }) {
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const hasWorkspace = useSalesCrmAccess((state) => Boolean(state.entitlement?.hasWorkspaceAccess));
  const visible = TABS.filter((tab) => actions.includes(tab.action));
  // The address names the section (?tab=database | configuration | templates), so the profile menu's CRM settings links
  // (owner, 18 Dec 2026) open the right one; a click on a section keeps the address in step, without a new history entry.
  const router = useRouter();
  const pathname = usePathname() ?? "/sales-crm/settings";
  const tabParam = tabOf(useSearchParams()?.get("tab"));
  const [requested, setRequested] = useState<TabId | null>(tabParam);
  useEffect(() => { if (tabParam) setRequested(tabParam); }, [tabParam]); // eslint-disable-line react-hooks/set-state-in-effect
  const choose = (id: TabId) => {
    setRequested(id);
    router.replace(`${pathname}?tab=${id}`, { scroll: false });
  };
  const [navSearch, setNavSearch] = useState("");

  if (!hasWorkspace || visible.length === 0) {
    return (
      <main className={styles["settings-page"]}>
        <ForbiddenPanel title="Settings is not part of your Sales CRM access" message="Ask an administrator if you need to manage Sales CRM settings." />
      </main>
    );
  }

  // A tab whose action was removed mid-session falls back to the first tab still allowed.
  const active = visible.find((tab) => tab.id === requested)?.id ?? visible[0].id;
  const filteredTabs = visible.filter((tab) => tab.label.toLocaleLowerCase().includes(navSearch.trim().toLocaleLowerCase()));

  return (
    <main className={styles["settings-page"]}>
      <CrmHero label="Settings" title={<>Settings &amp; Administration</>} subtitle="Manage the database, CRM configuration and message templates." />
      <div className={styles["wp18-layout"]}>
        <nav className={styles["wp18-tabs"]} aria-label="Settings sections">
          <label className={styles["wp21-settings-search"]}>
            <span className={styles["wp18-sr-only"]}>Search settings</span>
            <input type="search" value={navSearch} onChange={(event) => setNavSearch(event.target.value)} placeholder="Search settings…" />
          </label>
          {filteredTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`${styles["wp18-tab"]} ${active === tab.id ? styles["wp18-tab-active"] : ""}`}
              aria-current={active === tab.id ? "page" : undefined}
              onClick={() => choose(tab.id)}
            >
              {tab.label}
            </button>
          ))}
          {filteredTabs.length === 0 && <p className={styles["wp18-muted"]}>No settings sections match.</p>}
        </nav>
        <div className={styles["wp18-panel"]}>
          {active === "database" && <SalesCrmDatabase embedded />}
          {active === "configuration" && <ConfigurationTab userId={userId} />}
          {active === "templates" && <TemplatesTab userId={userId} />}
        </div>
      </div>
    </main>
  );
}
