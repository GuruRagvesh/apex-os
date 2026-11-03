"use client";

// SalesCRM — Settings page
// Replaces the placeholder with a full settings management module

import { useState } from "react";
import ProfileSettings from "./ProfileSettings";
// UserManagement.tsx and RolePermissions.tsx (the standalone CRM's own user
// and role administration) are kept in this folder but no longer rendered:
// Sales CRM has no separate identities, roles or passwords. People and their
// CRM access are managed in Apex OS Users & Roles (Phase 0E).
import Link from "next/link";
import { useAuthStore } from "@apex/core-identity";
import CRMConfiguration from "./CRMConfiguration";
import ImportData from "./ImportData";
import AuditLogs from "./AuditLogs";
import BackupRestore from "./BackupRestore";
import Integrations from "./Integrations";
import styles from "../styles/settings.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

type SettingsSection = "profile" | "users" | "audit" | "integrations" | "backup" | "import" | "crm";

const SETTINGS_SECTIONS: { id: SettingsSection; label: string; icon: string }[] = [
  { id: "profile", label: "Profile", icon: "P" },
  { id: "users", label: "Users & Access", icon: "U" },
  { id: "audit", label: "Activity Logs", icon: "A" },
  { id: "integrations", label: "Integrations", icon: "V" },
  { id: "backup", label: "Backup & Restore", icon: "B" },
  { id: "import", label: "Import Data", icon: "I" },
  { id: "crm", label: "Advanced Configuration", icon: "C" },
];

export default function SettingsPage() {
  const [activeSection, setActiveSection] = useState<SettingsSection>("profile");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredSections = SETTINGS_SECTIONS.filter((section) => section.label.toLowerCase().includes(searchQuery.toLowerCase()));

  const renderSettingsContent = () => {
    switch (activeSection) {
      case "profile":
        return <ProfileSettings />;
      case "users":
        return <ApexUsersAndAccess />;
      case "audit":
        return <AuditLogs />;
      case "integrations":
        return <Integrations />;
      case "backup":
        return <BackupRestore />;
      case "import":
        return <ImportData />;
      case "crm":
        return <CRMConfiguration />;
      default:
        return null;
    }
  };

  return (
    <div className={styles["settings-page"]}>
      <div className={styles["settings-admin-header"]}>
        <div>
          <h1 className={styles["settings-admin-title"]}>Settings & Administration</h1>
          <p className={styles["settings-admin-subtitle"]}>Manage workspace preferences, users, and integrations.</p>
        </div>
      </div>
      <div className={styles["settings-layout"]}>
        {/* Left sidebar navigation */}
        <nav className={styles["settings-sidebar-nav"]}>
          <div className={styles["settings-search-container"]}>
            <input className={`${ui["ui-input"]} ui-input-sm ${styles["settings-search-input"]}`} placeholder="Search Settings..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
          </div>
          {filteredSections.map((section) => (
            <button
              key={section.id}
              className={`${styles["settings-sidebar-item"]} ${activeSection === section.id ? styles["settings-sidebar-item-active"] : ""}`}
              onClick={() => setActiveSection(section.id)}
            >
              <span className={styles["settings-sidebar-item-icon"]}>{section.icon}</span>
              <span className={styles["settings-sidebar-item-label"]}>{section.label}</span>
            </button>
          ))}
        </nav>

        {/* Content panel */}
        <div className={styles["settings-content-panel"]}>{renderSettingsContent()}</div>
      </div>
    </div>
  );
}

/** Replaces the standalone CRM user administration with a pointer to Apex. */
function ApexUsersAndAccess() {
  const { user } = useAuthStore();
  const role = (user?.role as any)?.name ?? "";
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
  return (
    <div className={ui["ui-card"]}>
      <h2 className={ui["ui-card-title"]}>Users &amp; Access</h2>
      <p className={ui["ui-card-subtitle"]}>
        Sales CRM uses your Apex OS account. There are no separate CRM users, passwords, roles or departments.
        Who can open Sales CRM, their functions and what they can see are managed in Apex OS.
      </p>
      {isAdmin ? (
        <p style={{ marginTop: 12 }}>
          <Link href="/users" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`}>Open Apex OS Users &amp; Roles</Link>
        </p>
      ) : (
        <p className={ui["ui-card-subtitle"]} style={{ marginTop: 12 }}>Ask an Apex OS administrator if someone needs a change.</p>
      )}
    </div>
  );
}
