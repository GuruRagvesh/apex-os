"use client";

// Sales CRM — Settings workspace (WP-18). Every tab reads and writes the Apex backend; nothing is kept in the browser.
// Tabs are gated only by the person's evaluated Sales CRM actions (never by a role name); the server still authorizes
// every call. The standalone CRM's browser-only panels (local profile, backup, local import validators, local audit,
// legacy integrations placeholder) are no longer mounted: Apex owns identity and backups, imports live in Database,
// and WP-19 mounts only a safe read-only communication status panel.

import { useState } from "react";
import Link from "next/link";
import { ForbiddenPanel, useAuth } from "@apex/sales-crm-shared";
import { useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../styles/settings.module.css";
import { SETTINGS_ACTIONS } from "../lib/settings-ui";
import AuditTab from "./audit/AuditTab";
import CompanyProfileTab from "./company/CompanyProfileTab";
import ConfigurationTab from "./configuration/ConfigurationTab";
import Integrations from "./Integrations";
import TemplatesTab from "./templates/TemplatesTab";

type TabId = "profile" | "company" | "users" | "permissions" | "audit" | "integrations" | "import" | "configuration" | "templates";

const TABS: Array<{ id: TabId; label: string; action: string | null }> = [
  { id: "profile", label: "Profile", action: null },
  { id: "users", label: "User Management", action: SETTINGS_ACTIONS.accessAdmin },
  { id: "permissions", label: "Role Permissions", action: SETTINGS_ACTIONS.accessAdmin },
  { id: "audit", label: "Activity Logs", action: SETTINGS_ACTIONS.audit },
  { id: "integrations", label: "Integrations", action: SETTINGS_ACTIONS.manage },
  { id: "import", label: "Import Data", action: SETTINGS_ACTIONS.databaseImport },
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
  const canManage = actions.includes(SETTINGS_ACTIONS.manage);
  const canAudit = actions.includes(SETTINGS_ACTIONS.audit);
  const visible = TABS.filter((tab) => (tab.action ? actions.includes(tab.action) : true));
  const [requested, setRequested] = useState<TabId | null>(null);
  const [navSearch, setNavSearch] = useState("");

  if (!hasWorkspace || (!canManage && !canAudit)) {
    return (
      <main className={styles["settings-page"]}>
        <ForbiddenPanel title="Settings is not part of your Sales CRM access" message="Ask an administrator if you need to manage Sales CRM settings or read the activity log." />
      </main>
    );
  }

  // A tab whose action was removed mid-session falls back to the first tab still allowed.
  const active = requested === "company" && canManage ? "company" : visible.find((tab) => tab.id === requested)?.id ?? visible[0].id;
  const filteredTabs = visible.filter((tab) => tab.label.toLocaleLowerCase().includes(navSearch.trim().toLocaleLowerCase()));

  return (
    <main className={styles["settings-page"]}>
      <div className={styles["settings-admin-header"]}>
        <div>
          <h1 className={styles["settings-admin-title"]}>Settings &amp; Administration</h1>
          <p className={styles["settings-admin-subtitle"]}>Manage workspace preferences, users, and integrations.</p>
        </div>
      </div>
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
              onClick={() => setRequested(tab.id)}
            >
              {tab.label}
            </button>
          ))}
          {filteredTabs.length === 0 && <p className={styles["wp18-muted"]}>No settings sections match.</p>}
        </nav>
        <div className={styles["wp18-panel"]}>
          {active === "profile" && <ProfileHub canManage={canManage} onCompany={() => setRequested("company")} />}
          {active === "users" && <ApexOwnerPanel kind="users" />}
          {active === "permissions" && <ApexOwnerPanel kind="permissions" />}
          {active === "import" && <ImportPanel />}
          {active === "configuration" && <ConfigurationTab userId={userId} />}
          {active === "company" && <CompanyProfileTab userId={userId} />}
          {active === "templates" && <TemplatesTab userId={userId} />}
          {active === "integrations" && <Integrations userId={userId} />}
          {active === "audit" && <AuditTab userId={userId} />}
        </div>
      </div>
    </main>
  );
}

/** Familiar profile choices; identity and passwords remain owned by Apex OS. */
function ProfileHub({ canManage, onCompany }: { canManage: boolean; onCompany: () => void }) {
  return (
    <div className={styles["wp18-link-grid"]}>
      <section className={`${ui["ui-card"]} ${styles["wp18-link-card"]}`} aria-labelledby="wp18-more-profile">
        <h2 id="wp18-more-profile" className={ui["ui-card-title"]}>My Profile</h2>
        <p className={ui["ui-card-subtitle"]}>Update your personal information in your canonical Apex OS profile.</p>
        <Link href="/profile" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`}>Open My Profile</Link>
      </section>
      <section className={`${ui["ui-card"]} ${styles["wp18-link-card"]}`} aria-labelledby="wp21-company-profile">
        <h2 id="wp21-company-profile" className={ui["ui-card-title"]}>Company Profile</h2>
        <p className={ui["ui-card-subtitle"]}>Manage the shared Sales CRM company details and their version history.</p>
        {canManage ? (
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={onCompany}>Open Company Profile</button>
        ) : (
          <p className={ui["ui-card-subtitle"]}>Company profile management is not part of your Sales CRM access.</p>
        )}
      </section>
      <section className={`${ui["ui-card"]} ${styles["wp18-link-card"]}`} aria-labelledby="wp21-password">
        <h2 id="wp21-password" className={ui["ui-card-title"]}>My Password</h2>
        <p className={ui["ui-card-subtitle"]}>Change your account password in Apex OS Security settings.</p>
        <Link href="/settings?tab=security" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`}>Open Password Settings</Link>
      </section>
    </div>
  );
}

/** User and access administration are one Apex-owned system, never a second CRM identity store. */
function ApexOwnerPanel({ kind }: { kind: "users" | "permissions" }) {
  const permissions = kind === "permissions";
  return (
    <section className={ui["ui-card"]}>
      <h2 className={ui["ui-card-title"]}>{permissions ? "Role Permissions" : "User Management"}</h2>
      <p className={ui["ui-card-subtitle"]}>{permissions ? "Sales CRM access is evaluated from Apex OS users, grants and actions—not from a separate CRM role matrix." : "Sales CRM uses the same people and account status as Apex OS; there are no duplicate CRM accounts."}</p>
      <Link href="/users" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["wp18-touch"]}`}>{permissions ? "Open Users & Roles" : "Open User Management"}</Link>
    </section>
  );
}

function ImportPanel() {
  return (
    <section className={ui["ui-card"]}>
      <h2 className={ui["ui-card-title"]}>Import Data</h2>
      <p className={ui["ui-card-subtitle"]}>Validated, server-driven imports and their history live in the Sales CRM Database workspace.</p>
      <Link href="/sales-crm/database" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`}>Open Import Data</Link>
    </section>
  );
}
