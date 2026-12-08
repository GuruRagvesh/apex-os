"use client";
import { Select } from "@apex/shared-ui";
import { useState } from "react";
import { salesCrmImportExportApi, type SalesCrmMasterCollectionPath } from "@apex/sales-crm-shared/api";
import ImportWorkflowDialog from "@apex/sales-crm-shared/components/ImportWorkflowDialog";
import { CollectionType } from "../lib/database-schema";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const PATHS: Record<CollectionType, SalesCrmMasterCollectionPath> = { Clients: "clients", Trainers: "trainers", Vendors: "vendors", "Service Lines": "service-lines", "Service Database": "service-lines", "Leads Master": "leads-master" };
const CHOICES: CollectionType[] = ["Clients", "Trainers", "Vendors", "Service Database", "Leads Master"];

/** Master-data import: the shared server-driven workflow plus the dataset choice. The browser never parses the file. */
export default function ImportDataModal({ onClose, initialCollection, onApplied }: { onClose: () => void; initialCollection?: CollectionType; onApplied?: (collection: CollectionType) => void }) {
  const [collection, setCollection] = useState<CollectionType>(initialCollection && CHOICES.includes(initialCollection) ? initialCollection : "Clients");
  return (
    <ImportWorkflowDialog
      id="master-import"
      title="Import master data"
      subtitle="The server checks every row first. Nothing is saved until you confirm."
      requiredAction="database.import"
      accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      fileHint="CSV or XLSX file (maximum 5 MB, 5,000 rows)"
      contextKey={collection}
      header={
        <div className={ui["ui-form-group"]}>
          <label className={ui["ui-label"]} htmlFor="master-import-dataset">Dataset</label>
          <Select id="master-import-dataset" className="w-full" triggerClassName={`${ui["ui-select"]} min-h-[44px]`} value={collection} onChange={(event) => setCollection(event.target.value as CollectionType)}>
            {CHOICES.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
          </Select>
        </div>
      }
      run={(file, dryRun) => salesCrmImportExportApi.masterImport(PATHS[collection], file, dryRun)}
      loadHistory={() => salesCrmImportExportApi.history("master")}
      onApplied={() => onApplied?.(collection)}
      onClose={onClose}
    />
  );
}
