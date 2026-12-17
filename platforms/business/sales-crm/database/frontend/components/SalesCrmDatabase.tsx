"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CrmHero, useAuth } from "@apex/sales-crm-shared";
import { SALES_CRM_DATABASE_CHANGED_EVENT, salesCrmImportExportApi, salesCrmMasterDataApi, type SalesCrmLinkedCollectionPath, type SalesCrmMasterCollectionPath, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import { CollectionType, DatabaseRecord } from "../lib/database-schema";
import { activeRecordCount } from "../lib/database-utils";
import DatabaseSection, { type LinkedDataState } from "./DatabaseSection";
import DatabaseModal from "./DatabaseModal";
import ImportDataModal from "./ImportDataModal";
import styles from "../styles/database.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PATHS: Record<CollectionType, SalesCrmMasterCollectionPath> = {
  Clients: "clients", Trainers: "trainers", Vendors: "vendors",
  "Service Lines": "service-lines", "Service Database": "service-lines", "Leads Master": "leads-master",
};
const DATASETS: Array<{ name: CollectionType; code: string; description: string }> = [
  { name: "Clients", code: "CL", description: "Account master" },
  { name: "Leads Master", code: "LM", description: "Lead reference data" },
  { name: "Vendors", code: "VN", description: "Partner directory" },
  { name: "Trainers", code: "TR", description: "Talent network" },
  { name: "Service Database", code: "SD", description: "Service catalog" },
];
const EMPTY: Record<string, DatabaseRecord[]> = Object.fromEntries(DATASETS.map(({ name }) => [name, []]));
/** The collections whose rows have a Linked Data column, and the server path that summarises them. */
const LINKED_PATHS: Partial<Record<CollectionType, SalesCrmLinkedCollectionPath>> = { Clients: "clients", Trainers: "trainers", Vendors: "vendors" };
const LINKED_LOADING: Record<string, LinkedDataState> = Object.fromEntries(Object.keys(LINKED_PATHS).map((name) => [name, { state: "loading", response: null }]));

function sectionFromQuery(value: string | null): CollectionType {
  if (value === "trainers") return "Trainers";
  if (value === "vendors") return "Vendors";
  if (value === "services") return "Service Database";
  if (value === "leads") return "Leads Master";
  return "Clients";
}
function messageFrom(error: unknown): string {
  const candidate = error as any;
  const message = candidate?.response?.data?.message || candidate?.message;
  return Array.isArray(message) ? message.join(", ") : message || "The master database request failed.";
}

/**
 * `embedded` (owner 2026-12-14): the master database as the Database tab of Settings, the same screen and the same server calls,
 * with a section heading instead of a page title and its own Import button (the top bar's Import only appears on the Database page).
 */
function DatabasePageContent({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const entitlement = useSalesCrmAccess((state) => state.entitlement);
  const actions = useMemo(() => new Set(entitlement?.actions ?? []), [entitlement?.actions]);
  const canManage = actions.has("database.manage");
  const canArchive = actions.has("database.archive");
  const canImport = actions.has("database.import");
  const canExport = actions.has("database.export");
  const [records, setRecords] = useState<Record<string, DatabaseRecord[]>>(EMPTY);
  const [linked, setLinked] = useState<Record<string, LinkedDataState>>(LINKED_LOADING);
  // The linked summary is a separate, read-only call: if it fails the table still shows, with a dash and the reason on hover.
  const loadLinked = useCallback(async (collection: CollectionType) => {
    const path = LINKED_PATHS[collection];
    if (!path) return;
    try { const response = await salesCrmMasterDataApi.linkedSummary(path); setLinked((current) => ({ ...current, [collection]: { state: "ready", response } })); }
    catch { setLinked((current) => ({ ...current, [collection]: { state: "error", response: null } })); }
  }, []);
  const [selectedDataset, setSelectedDataset] = useState<CollectionType>(() => sectionFromQuery(searchParams.get("section")));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mutationBusy, setMutationBusy] = useState(false);
  const [modalCollection, setModalCollection] = useState<CollectionType | null>(null);
  const [modalRecord, setModalRecord] = useState<DatabaseRecord | null>(null);
  // The import dialog belongs to the person who opened it: another account on the same screen never inherits it.
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [importFor, setImportFor] = useState<string | null>(null);
  const importOpen = importFor !== null && importFor === userId && canImport;
  const setImportOpen = useCallback((open: boolean) => setImportFor(open ? userId : null), [userId]);

  // `background` is a realtime refresh: the table stays on screen, and a failed refresh keeps what is shown (a refusal still
  // reaches the workspace guard through the API client).
  const load = useCallback(async (background = false) => {
    if (!background) { setLoading(true); setError(null); }
    try {
      const entries = await Promise.all(DATASETS.map(async ({ name }) => [name, await salesCrmMasterDataApi.listAll<DatabaseRecord>(PATHS[name], true)] as const));
      setRecords(Object.fromEntries(entries));
      if (background) setError(null);
      void Promise.all((Object.keys(LINKED_PATHS) as CollectionType[]).map((name) => loadLinked(name)));
    } catch (loadError) { if (!background) setError(messageFrom(loadError)); }
    finally { if (!background) setLoading(false); }
  }, [loadLinked]);
  // The first read starts a microtask after the effect, so the effect body itself sets no state.
  useEffect(() => { void Promise.resolve().then(() => load()); }, [load]);
  // Realtime (WP-20 S5): this screen keeps its data in component state, so the workspace tells it, with no detail, that the
  // master data may have changed; it re-reads through the same authorized calls as on open.
  useEffect(() => {
    const onChanged = () => { void load(true); };
    window.addEventListener(SALES_CRM_DATABASE_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(SALES_CRM_DATABASE_CHANGED_EVENT, onChanged);
  }, [load]);

  useEffect(() => {
    const section = searchParams.get("section");
    const wantsAdd = searchParams.get("action") === "add";
    // The screen state follows the address a microtask later, so the effect body itself sets none.
    void Promise.resolve().then(() => {
      if (section) setSelectedDataset(sectionFromQuery(section));
      if (!wantsAdd) return;
      const requested = sectionFromQuery(section);
      if (requested === "Trainers" && canManage) { setModalCollection(requested); setModalRecord(null); }
      else if (!canManage) setNotice("You do not have permission to add master-data records.");
    });
    if (!wantsAdd) return;
    const params = new URLSearchParams(searchParams.toString()); params.delete("action");
    router.replace(`${pathname}${params.size ? `?${params}` : ""}`);
  }, [canManage, pathname, router, searchParams]);

  useEffect(() => {
    const open = () => canImport ? setImportOpen(true) : setNotice("You do not have permission to import master data.");
    window.addEventListener("salescrm:open-database-import", open);
    return () => window.removeEventListener("salescrm:open-database-import", open);
  }, [canImport, setImportOpen]);

  const refreshCollection = async (collection: CollectionType) => {
    const next = await salesCrmMasterDataApi.listAll<DatabaseRecord>(PATHS[collection], true);
    setRecords((current) => ({ ...current, [collection]: next }));
    void loadLinked(collection);
  };
  const handleAdd = (collection: CollectionType) => {
    if (!canManage) return setNotice("You do not have permission to add master-data records.");
    setModalCollection(collection); setModalRecord(null);
  };
  const handleUpdate = (collection: CollectionType, record: DatabaseRecord) => {
    if (!canManage) return setNotice("You do not have permission to edit master-data records.");
    setModalCollection(collection); setModalRecord(record);
  };
  const handleSave = async (record: DatabaseRecord) => {
    if (!modalCollection || mutationBusy) return;
    setMutationBusy(true); setError(null);
    try {
      const { id, archived, archived_at, created_at, updated_at, ...data } = record;
      if (modalRecord?.id) await salesCrmMasterDataApi.update(PATHS[modalCollection], String(modalRecord.id), data);
      else await salesCrmMasterDataApi.create(PATHS[modalCollection], data);
      await refreshCollection(modalCollection);
      const wasUpdate = Boolean(modalRecord);
      setModalCollection(null); setModalRecord(null); setNotice(wasUpdate ? "Record updated." : "Record created.");
    } catch (saveError) { setError(messageFrom(saveError)); }
    finally { setMutationBusy(false); }
  };
  const handleArchive = async (collection: CollectionType, recordId: string, archived: boolean) => {
    if (!canArchive || mutationBusy) return setNotice("You do not have permission to archive master-data records.");
    setMutationBusy(true); setError(null);
    try { await salesCrmMasterDataApi.archive(PATHS[collection], recordId, archived); await refreshCollection(collection); setNotice(archived ? "Record archived." : "Record restored."); }
    catch (archiveError) { setError(messageFrom(archiveError)); }
    finally { setMutationBusy(false); }
  };

  const selectedRecords = records[selectedDataset] ?? [];
  const exportSelected = async () => { if (!canExport) return setNotice("You do not have permission to export master data."); setMutationBusy(true); try { const result = await salesCrmImportExportApi.exportMaster(PATHS[selectedDataset]); const url = URL.createObjectURL(result.blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = result.fileName; anchor.click(); URL.revokeObjectURL(url); } catch (failure) { setError(messageFrom(failure)); } finally { setMutationBusy(false); } };
  const exportButton = canExport && <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => void exportSelected()} disabled={mutationBusy}>Export CSV</button>;
  return (
    <div className={`${styles["db-page-container"]} ${embedded ? styles["db-embedded"] : ""}`} aria-busy={loading || mutationBusy}>
      {embedded ? (
        <div className={styles["db-page-header"]}>
          <div><h2 className={styles["db-page-title"]}>Database</h2><p className={styles["db-embedded-subtitle"]}>Master lists: clients, leads master, vendors, trainers and services. Import, export and edit them here.</p></div>
          <div className={styles["db-header-actions"]}>
            {canImport && <button className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setImportOpen(true)} disabled={mutationBusy}>Import</button>}
            {exportButton}
          </div>
        </div>
      ) : (
        <CrmHero label="Master Database" title="Master Database" subtitle="Clients, leads master, vendors, trainers and services" actions={exportButton} />
      )}
      <div className={styles["db-switcher-container"]}><div className={styles["db-switcher"]}>{DATASETS.map((item) => (
        <button key={item.name} className={`${styles["db-switch-button"]} ${selectedDataset === item.name ? styles["db-switch-button-active"] : ""}`} onClick={() => setSelectedDataset(item.name)}>
          <span className={styles["db-switch-code"]}>{item.code}</span><span className={styles["db-switch-copy"]}><span className={styles["db-switch-label"]}>{item.name}</span><span className={styles["db-switch-meta"]}>{item.description}</span></span><span className={styles["db-switch-count"]}>{activeRecordCount(records[item.name])}</span>
        </button>))}</div></div>
      {loading ? <div className={ui["ui-notice"]}>Loading live master data…</div> : error ? (
        <div className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}><span>{error}</span> <button className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => void load()}>Retry</button></div>
      ) : <DatabaseSection title={selectedDataset} records={selectedRecords} linked={linked[selectedDataset]} canAdd={canManage && !mutationBusy} canEditRecord={() => canManage && !mutationBusy} canArchive={canArchive && !mutationBusy} onAdd={handleAdd} onUpdate={handleUpdate} onArchive={(collection, id, archived) => void handleArchive(collection, id, archived)} />}
      {modalCollection && <DatabaseModal collection={modalCollection} record={modalRecord} onClose={() => { if (!mutationBusy) { setModalCollection(null); setModalRecord(null); } }} onSave={(record) => void handleSave(record)} />}
      {importOpen && <ImportDataModal initialCollection={selectedDataset} onClose={() => setImportOpen(false)} onApplied={(collection) => void refreshCollection(collection)} />}
      {notice && <div className={ui["ui-modal-overlay"]} onMouseDown={(e) => { if (e.target === e.currentTarget) setNotice(null); }}><div className={`${ui["ui-modal"]} ${styles["db-modal-sm"]} ${styles["db-modal-center"]}`}><h3 className={ui["ui-modal-header"]}>Notice</h3><div className={ui["ui-modal-body"]}><p>{notice}</p></div><div className={ui["ui-modal-footer"]}><button className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => setNotice(null)}>Close</button></div></div></div>}
    </div>
  );
}

export default function SalesCrmDatabase({ embedded = false }: { embedded?: boolean } = {}) { return <Suspense fallback={<div>Loading Database…</div>}><DatabasePageContent embedded={embedded} /></Suspense>; }
