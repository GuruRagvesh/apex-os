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

type TabId = "configuration" | "company" | "templates" | "integrations" | "audit" | "more";

const TABS: Array<{ id: TabId; label: string; action: string | null }> = [
  { id: "configuration", label: "CRM configuration", action: SETTINGS_ACTIONS.manage },
  { id: "company", label: "Company profile", action: SETTINGS_ACTIONS.manage },
  { id: "templates", label: "Templates", action: SETTINGS_ACTIONS.manage },
  { id: "integrations", label: "Integrations", action: SETTINGS_ACTIONS.manage },
  { id: "audit", label: "Activity log", action: SETTINGS_ACTIONS.audit },
  { id: "more", label: "Users, import and profile", action: null },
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

  if (!hasWorkspace || (!canManage && !canAudit)) {
    return (
      <main className={styles["settings-page"]}>
        <ForbiddenPanel title="Settings is not part of your Sales CRM access" message="Ask an administrator if you need to manage Sales CRM settings or read the activity log." />
      </main>
    );
  }

  // A tab whose action was removed mid-session falls back to the first tab still allowed.
  const active = visible.find((tab) => tab.id === requested)?.id ?? visible[0].id;

  return (
    <main className={styles["settings-page"]}>
      <div className={styles["settings-admin-header"]}>
        <div>
          <h1 className={styles["settings-admin-title"]}>Sales CRM settings</h1>
          <p className={styles["settings-admin-subtitle"]}>Shared configuration, company profile, communication templates and the activity log.</p>
        </div>
      </div>
      <div className={styles["wp18-layout"]}>
        <nav className={styles["wp18-tabs"]} aria-label="Settings sections">
          {visible.map((tab) => (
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
        </nav>
        <div className={styles["wp18-panel"]}>
          {active === "configuration" && <ConfigurationTab userId={userId} />}
          {active === "company" && <CompanyProfileTab userId={userId} />}
          {active === "templates" && <TemplatesTab userId={userId} />}
          {active === "integrations" && <Integrations userId={userId} />}
          {active === "audit" && <AuditTab userId={userId} />}
          {active === "more" && <MoreLinks actions={actions} />}
        </div>
      </div>
    </main>
  );
}

/** Pointers to where Apex owns these things now (no role-name checks: the links follow the person's actions). */
function MoreLinks({ actions }: { actions: string[] }) {
  return (
    <div className={styles["wp18-link-grid"]}>
      <section className={ui["ui-card"]} aria-labelledby="wp18-more-profile">
        <h2 id="wp18-more-profile" className={ui["ui-card-title"]}>Your profile and password</h2>
        <p className={ui["ui-card-subtitle"]}>Sales CRM uses your Apex OS account. Change your details and password in your Apex profile.</p>
        <Link href="/profile" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`}>Open my Apex profile</Link>
      </section>
      <section className={ui["ui-card"]} aria-labelledby="wp18-more-users">
        <h2 id="wp18-more-users" className={ui["ui-card-title"]}>Users &amp; access</h2>
        <p className={ui["ui-card-subtitle"]}>There are no separate CRM users, roles or passwords. Who can open Sales CRM and what they can do is managed in Apex OS.</p>
        {actions.includes(SETTINGS_ACTIONS.accessAdmin) ? (
          <Link href="/users" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]} ${styles["wp18-touch"]}`}>Open Apex OS Users &amp; Roles</Link>
        ) : (
          <p className={ui["ui-card-subtitle"]}>Ask an Apex OS administrator if someone needs a change.</p>
        )}
      </section>
      <section className={ui["ui-card"]} aria-labelledby="wp18-more-import">
        <h2 id="wp18-more-import" className={ui["ui-card-title"]}>Import data</h2>
        <p className={ui["ui-card-subtitle"]}>Imports are validated and applied on the server from Database.</p>
        {actions.includes(SETTINGS_ACTIONS.databaseImport) ? (
          <Link href="/sales-crm/database" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`}>Go to Database</Link>
        ) : (
          <p className={ui["ui-card-subtitle"]}>Importing is not part of your Sales CRM access.</p>
        )}
      </section>
    </div>
  );
}
