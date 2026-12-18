"use client";

import { useEffect, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { classifyCrmError, type LeadRequirementInput, type RequirementDetail } from "@apex/sales-crm-shared";
import { salesCrmClientsApi, salesCrmLeadsApi, salesCrmRequirementsApi } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { isStaleRecordError, newRequestKey } from "@apex/sales-crm-shared/lib/crm-format";
import { SearchableSelect, Select } from "@apex/shared-ui";
import RequirementField from "./RequirementField";
import {
  EMPTY_REQUIREMENT_FORM, PRIORITIES, REQUIREMENT_STATUS_OPTIONS, changesFromForm, createFieldsFromForm, formFromRequirement, validateRequirementForm,
  type RequirementFormErrors, type RequirementFormState,
} from "../lib/requirement-view";
import styles from "../styles/requirements.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/** The client picker asks the server for at most this many matches (the server's own cap) and searches by name from there. */
const CLIENT_PICKER_LIMIT = 50; // = the server's CLIENT_OPTIONS_MAX; the API layer also clamps to it
const CLIENT_SEARCH_DELAY_MS = 250;

interface BaseProps {
  onClose: () => void;
  onSaved: (requirement: RequirementDetail) => void;
}

interface CreateProps extends BaseProps {
  mode: "create";
  /** Starting from a client page: the client is fixed (shown, not chosen) and only its contact is picked. */
  fixedClient?: { id: string; name: string };
  /** Starting from a lead: keep the canonical form, but create through the lead-linked route and sourcing lifecycle. */
  leadContext?: { id: string; companyId?: string; companyName: string; pocName?: string };
}

/** What a draft form hands to the screen that saves it. */
export interface RequirementDraftHandle {
  /** The requirement to send, or null after showing what is missing in the form. */
  collect: () => LeadRequirementInput | null;
}

/** The same create fields without a dialog or buttons: the surrounding screen saves them (a lead's change to Level 4(A)). */
interface DraftProps {
  mode: "draft";
  /** Unique on the page: several drafts can be open together. */
  id: string;
  leadContext: NonNullable<CreateProps["leadContext"]>;
  handle: Ref<RequirementDraftHandle>;
}

interface EditProps extends BaseProps {
  mode: "edit";
  requirement: RequirementDetail;
  /**
   * Someone else saved this requirement first (409 SALES_CRM_STALE_RECORD). The screen reloads it and shows the message;
   * the dialog is keyed by `updatedAt`, so it is re-created from the fresh record and the draft is reset.
   */
  onStale: (message: string) => void;
  /** Shown at the top of the form (the stale-edit explanation after a reload). */
  notice?: string;
}

/**
 * Create a requirement directly (requirements.manage) or edit one. Editing sends only the changed fields together with the
 * version that was loaded. Budget inputs appear only when the server says this person may change budgets (`access.canMutateBudget`);
 * a hidden budget is never sent back.
 */
export default function RequirementForm(props: CreateProps | EditProps | DraftProps) {
  const editing = props.mode === "edit" ? props.requirement : null;
  const requestKey = useRef(newRequestKey());
  const [initial] = useState<RequirementFormState>(() => (editing ? formFromRequirement(editing) : EMPTY_REQUIREMENT_FORM));
  const [form, setForm] = useState<RequirementFormState>(initial);
  const leadContext = props.mode === "edit" ? undefined : props.leadContext;
  const fixedClient = (props.mode === "create" ? props.fixedClient : undefined) ?? (leadContext?.companyId ? { id: leadContext.companyId, name: leadContext.companyName } : undefined);
  const [clientId, setClientId] = useState(fixedClient?.id ?? "");
  const [pocId, setPocId] = useState("");
  const [errors, setErrors] = useState<RequirementFormErrors>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  // Clients are searched on the server by name, never narrowed from a first page held in the browser. The typed text is kept while
  // results load, and the previous results stay on screen until the new ones arrive.
  const [clientSearch, setClientSearch] = useState("");
  const [clientTerm, setClientTerm] = useState("");
  const [chosenClient, setChosenClient] = useState<{ id: string; companyName: string } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setClientTerm(clientSearch.trim()), clientSearch.trim() === clientTerm ? 0 : CLIENT_SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [clientSearch, clientTerm]);
  const clients = useQuery({
    queryKey: ["sales-crm", "requirement-form", "clients", clientTerm],
    enabled: !editing && !fixedClient,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => salesCrmClientsApi.options({ search: clientTerm || undefined, limit: CLIENT_PICKER_LIMIT }, signal),
  });
  const clientOptions = clients.data ?? [];
  const chosenMissing = clientId && chosenClient && chosenClient.id === clientId && !clientOptions.some((client) => client.id === clientId);
  let clientStatus: string | null = null;
  if (clients.isError) clientStatus = null;
  else if (clients.isFetching) clientStatus = "Loading clients…";
  else if (clients.data && clients.data.length === 0) clientStatus = clientTerm ? `No client matches “${clientTerm}”.` : "There are no clients yet. Add a client first, then record the requirement.";
  else if (clients.data && clients.data.length >= CLIENT_PICKER_LIMIT) clientStatus = `Showing the first ${CLIENT_PICKER_LIMIT}. Type a name to narrow the list.`;
  const contacts = useQuery({ queryKey: ["sales-crm", "requirement-form", "contacts", clientId], enabled: !editing && Boolean(clientId), retry: false, refetchOnWindowFocus: false, queryFn: ({ signal }) => salesCrmClientsApi.contacts(clientId, signal) });
  const sourcingOwners = useQuery({
    queryKey: ["sales-crm", "requirement-form", "sourcing-owners"],
    enabled: !editing,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmRequirementsApi.sourcingOwners({ limit: 50 }, signal),
  });

  // The client's primary contact (or its only one) is the default; the person can change it.
  const defaultPoc = contacts.data?.find((contact) => contact.isPrimary)?.id ?? (contacts.data?.length === 1 ? contacts.data[0].id : "");
  const effectivePoc = pocId || defaultPoc;
  const canBudget = editing ? editing.access?.canMutateBudget === true : true;
  const set = (key: keyof RequirementFormState, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const changes = editing ? changesFromForm(form, initial, editing.updatedAt) : null;

  /** Checks the form and shows what is missing; true when it can be saved. */
  const validate = () => {
    const found = validateRequirementForm(form);
    if (!editing && !clientId) found.client = "Choose the client";
    // A lead's own client may have no contact ("No linked contact"); every other way in must name one.
    if (!editing && !leadContext?.companyId && !effectivePoc) found.poc = "Choose the client's contact";
    if (!editing && !form.category.trim()) found.category = "Choose or enter a training category";
    if (!editing && !form.technologies.trim()) found.technologies = "Enter at least one technology or tool";
    if (!editing && !form.deliveryMode.trim()) found.deliveryMode = "Enter the delivery mode";
    setErrors(found);
    return Object.keys(found).length === 0;
  };
  const leadRequirement = (): LeadRequirementInput => ({ ...createFieldsFromForm(form), clientId, pocId: effectivePoc || undefined });
  useImperativeHandle(props.mode === "draft" ? props.handle : null, () => ({ collect: () => (validate() ? leadRequirement() : null) }));

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (saving || props.mode === "draft") return;
    if (!validate()) return;
    if (editing && !changes) return;
    setSaving(true);
    setServerError("");
    try {
      if (props.mode === "edit") {
        // A budget the person cannot change is never part of the request, whatever the form holds.
        const body = { ...changes! } as Record<string, unknown>;
        if (!canBudget) { delete body.requirementBudget; delete body.trainerBudget; }
        props.onSaved(await salesCrmRequirementsApi.update(props.requirement.id, body as never));
      } else {
        const fields = createFieldsFromForm(form);
        props.onSaved(leadContext
          ? await salesCrmLeadsApi.addRequirement(leadContext.id, { ...leadRequirement(), creationRequestId: requestKey.current }) as RequirementDetail
          : await salesCrmRequirementsApi.createDirect({ ...fields, clientId, pocId: effectivePoc, creationRequestId: requestKey.current }));
      }
    } catch (error) {
      const failure = classifyCrmError(error);
      if (failure.kind === "cancelled") { setSaving(false); return; }
      if (props.mode === "edit" && isStaleRecordError(error)) { setSaving(false); props.onStale(failure.message); return; }
      setServerError(failure.message);
      setSaving(false);
    }
  };

  const id = props.mode === "draft" ? props.id : editing ? "requirement-edit" : "requirement-create";
  const fields = (
    <>
      {!editing && (!leadContext || !leadContext.companyId) && (
        <div className={styles["req-form-grid"]}>
          <RequirementField id={`${id}-f-client`} label="Client" required error={errors.client}>
            {(field) => fixedClient ? (
              <input {...field} type="text" readOnly aria-readonly="true" value={fixedClient.name} />
            ) : (
              <>
                <input
                  id={`${id}-client-search`}
                  type="search"
                  className={ui["ui-input"]}
                  placeholder="Search clients by name"
                  aria-label="Search clients"
                  autoComplete="off"
                  maxLength={200}
                  data-autofocus
                  value={clientSearch}
                  disabled={saving}
                  onChange={(e) => setClientSearch(e.target.value)}
                />
                <div aria-busy={clients.isFetching}>
                <SearchableSelect
                  id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]}
                  className="mt-2 w-full"
                  triggerClassName={ui["ui-select"]}
                  value={clientId}
                  disabled={saving || (clients.isPending && !clientId)}
                  onChange={(e) => {
                    const picked = clientOptions.find((client) => client.id === e.target.value) ?? null;
                    setChosenClient(picked ? { id: picked.id, companyName: picked.companyName } : null);
                    setClientId(e.target.value);
                    setPocId("");
                    setErrors((c) => ({ ...c, client: undefined }));
                  }}
                >
                  <option value="">{clients.isPending ? "Loading clients…" : "Choose a client"}</option>
                  {chosenMissing ? <option value={clientId}>{chosenClient!.companyName}</option> : null}
                  {clientOptions.map((client) => <option key={client.id} value={client.id}>{client.companyName}</option>)}
                </SearchableSelect>
                </div>
                <div aria-live="polite" data-testid="client-picker-status">
                  {clients.isError ? (
                    <div className={styles["req-hint"]} data-testid="client-picker-error">
                      The list of clients could not be loaded.{" "}
                      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => void clients.refetch()}>Try again</button>
                    </div>
                  ) : clientStatus ? <div className={styles["req-hint"]}>{clientStatus}</div> : null}
                </div>
              </>
            )}
          </RequirementField>
          <RequirementField id={`${id}-f-poc`} label="Client contact" required error={errors.poc}>
            {(field) => (
              <SearchableSelect id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]} className="w-full" triggerClassName={ui["ui-select"]} value={effectivePoc} disabled={saving || !clientId || contacts.isPending} onChange={(e) => { setPocId(e.target.value); setErrors((c) => ({ ...c, poc: undefined })); }}>
                <option value="">{clientId ? "Choose a contact" : "Choose a client first"}</option>
                {(contacts.data ?? []).map((contact) => <option key={contact.id} value={contact.id}>{`${contact.firstName} ${contact.lastName}`.trim()}</option>)}
              </SearchableSelect>
            )}
          </RequirementField>
        </div>
      )}
      {!editing && leadContext?.companyId && (
        <div className={styles["req-form-grid"]}>
          <RequirementField id={`${id}-f-client`} label="Client company">
            {(field) => <input {...field} type="text" readOnly aria-readonly="true" value={leadContext.companyName} />}
          </RequirementField>
          <RequirementField id={`${id}-f-poc`} label="Client contact">
            {(field) => leadContext.companyId ? (
              <SearchableSelect id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]} className="w-full" triggerClassName={ui["ui-select"]} value={effectivePoc} disabled={saving || contacts.isPending} onChange={(e) => setPocId(e.target.value)}>
                <option value="">{contacts.isPending ? "Loading contacts…" : "No linked contact"}</option>
                {(contacts.data ?? []).map((contact) => <option key={contact.id} value={contact.id}>{`${contact.firstName} ${contact.lastName}`.trim()}</option>)}
              </SearchableSelect>
            ) : <input {...field} type="text" readOnly aria-readonly="true" value={leadContext.pocName || "Not linked to a client contact"} />}
          </RequirementField>
        </div>
      )}
      {clients.isError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{classifyCrmError(clients.error).message}</div>}

      <RequirementField id={`${id}-f-title`} label="Title" required error={errors.title}>
        {(field) => <input {...field} data-autofocus={editing || fixedClient ? true : undefined} autoFocus={props.mode === "draft"} type="text" maxLength={250} value={form.title} onChange={(e) => set("title", e.target.value)} disabled={saving} />}
      </RequirementField>
      <RequirementField id={`${id}-f-details`} label="Details">
        {(field) => <textarea {...field} className={ui["ui-textarea"]} rows={3} maxLength={10000} value={form.details} onChange={(e) => set("details", e.target.value)} disabled={saving} />}
      </RequirementField>
      <div className={styles["req-form-grid"]}>
        <RequirementField id={`${id}-f-priority`} label="Priority">
          {(field) => (
            <Select id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]} className="w-full" triggerClassName={ui["ui-select"]} value={form.priority} onChange={(e) => set("priority", e.target.value)} disabled={saving}>
              {PRIORITIES.map((item) => <option key={item} value={item}>{item}</option>)}
            </Select>
          )}
        </RequirementField>
        {editing && (
          <RequirementField id={`${id}-f-status`} label="Status">
            {(field) => (
              <Select id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]} className="w-full" triggerClassName={ui["ui-select"]} value={form.status} onChange={(e) => set("status", e.target.value)} disabled={saving}>
                {REQUIREMENT_STATUS_OPTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
              </Select>
            )}
          </RequirementField>
        )}
        <RequirementField id={`${id}-f-timeline`} label="Timeline">
          {(field) => <input {...field} type="text" maxLength={250} value={form.timeline} onChange={(e) => set("timeline", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-category`} label="Training category" required={!editing} error={errors.category}>
          {(field) => <input {...field} type="text" maxLength={100} value={form.category} onChange={(e) => set("category", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-technologies`} label="Technologies / tools" required={!editing} hint="Separate with commas" error={errors.technologies}>
          {(field) => <input {...field} type="text" value={form.technologies} onChange={(e) => set("technologies", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-mode`} label="Delivery mode" required={!editing} error={errors.deliveryMode}>
          {(field) => <input {...field} type="text" maxLength={30} value={form.deliveryMode} onChange={(e) => set("deliveryMode", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-location`} label="Location">
          {(field) => <input {...field} type="text" maxLength={250} value={form.location} onChange={(e) => set("location", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-batch`} label="Batch size" error={errors.batchSize}>
          {(field) => <input {...field} type="text" inputMode="numeric" value={form.batchSize} onChange={(e) => set("batchSize", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-batches`} label="Number of batches" error={errors.numberOfBatches}>
          {(field) => <input {...field} type="text" inputMode="numeric" value={form.numberOfBatches} onChange={(e) => set("numberOfBatches", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-duration`} label="Training duration in hours" error={errors.trainingDuration}>
          {(field) => <input {...field} type="text" inputMode="decimal" value={form.trainingDuration} onChange={(e) => set("trainingDuration", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-cost-mode`} label="Cost mode">
          {(field) => <Select id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]} className="w-full" triggerClassName={ui["ui-select"]} value={form.costMode} onChange={(e) => set("costMode", e.target.value)} disabled={saving}><option value="PER_DAY">Per day</option><option value="PER_HOUR">Per hour</option></Select>}
        </RequirementField>
        <RequirementField id={`${id}-f-unit-cost`} label={form.costMode === "PER_HOUR" ? "Cost per hour" : "Cost per day"} error={errors.costPerUnit}>
          {(field) => <input {...field} type="text" inputMode="decimal" value={form.costPerUnit} onChange={(e) => set("costPerUnit", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-start`} label="Training start">
          {(field) => <input {...field} type="date" value={form.trainingStartDate} onChange={(e) => set("trainingStartDate", e.target.value)} disabled={saving} />}
        </RequirementField>
        <RequirementField id={`${id}-f-end`} label="Training end" error={errors.trainingEndDate}>
          {(field) => <input {...field} type="date" value={form.trainingEndDate} onChange={(e) => set("trainingEndDate", e.target.value)} disabled={saving} />}
        </RequirementField>
        {canBudget && (
          <>
            <RequirementField id={`${id}-f-budget`} label="Requirement budget" error={errors.requirementBudget}>
              {(field) => <input {...field} type="text" inputMode="decimal" value={form.requirementBudget} onChange={(e) => set("requirementBudget", e.target.value)} disabled={saving} />}
            </RequirementField>
            <RequirementField id={`${id}-f-trainer-budget`} label="Trainer budget" error={errors.trainerBudget}>
              {(field) => <input {...field} type="text" inputMode="decimal" value={form.trainerBudget} onChange={(e) => set("trainerBudget", e.target.value)} disabled={saving} />}
            </RequirementField>
          </>
        )}
        {!editing && (
          <RequirementField id={`${id}-f-sourcing-lead`} label="Sourcing lead">
            {(field) => <SearchableSelect id={field.id} aria-invalid={field["aria-invalid"]} aria-describedby={field["aria-describedby"]} className="w-full" triggerClassName={ui["ui-select"]} value={form.sourcingLeadId} onChange={(e) => set("sourcingLeadId", e.target.value)} disabled={saving || sourcingOwners.isPending}><option value="">Select sourcing lead</option>{(sourcingOwners.data ?? []).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</SearchableSelect>}
          </RequirementField>
        )}
      </div>
    </>
  );
  if (props.mode === "draft") return fields;
  return (
    <CrmDialog
      id={id}
      title={editing ? "Edit requirement" : "New requirement"}
      subtitle={editing ? editing.title : "Record a client requirement directly"}
      onClose={props.onClose}
      busy={saving}
      requiredAction="requirements.manage"
      footer={
        <>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={props.onClose} disabled={saving}>Cancel</button>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => void submit()} disabled={saving || (Boolean(editing) && !changes)}>{saving ? "Saving…" : editing ? "Save changes" : "Create requirement"}</button>
        </>
      }
    >
      <form onSubmit={submit} noValidate>
        {props.mode === "edit" && props.notice && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-warning"]}`}>{props.notice}</div>}
        {serverError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{serverError}</div>}

        {fields}
      </form>
    </CrmDialog>
  );
}
