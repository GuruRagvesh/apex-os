"use client";

import { SearchableSelect } from "@apex/shared-ui";
import { useEffect, useState } from "react";
import type { SourcingOwnerOption } from "@apex/sales-crm-shared";
import { salesCrmRequirementsApi } from "@apex/sales-crm-shared/api";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../styles/leads.module.css";

/** The server returns at most this many people per search; the list says so and asks the person to type to narrow it. */
const PAGE_LIMIT = 25;
const SEARCH_DELAY_MS = 250;

interface Props {
  /** Span both columns of the stage form grid (default). */
  fullWidth?: boolean;
  id: string;
  label: string;
  /** The chosen user id, or "" for nobody. */
  value: string;
  onChange: (userId: string) => void;
  error?: string;
}

type Settled = { key: string; options: SourcingOwnerOption[] | null }; // null = the request failed
type Load = { state: "loading" } | { state: "ready"; options: SourcingOwnerOption[] } | { state: "error" };

/**
 * Who will source this requirement. The list comes from the server, which evaluates each person's Sales CRM access right now
 * (never from role or department names), and the server checks the choice again when the stage is saved. Choosing nobody is fine:
 * the requirement is then open to anyone doing sourcing work.
 */
export default function FulfillmentOwnerPicker({ id, label, value, onChange, error, fullWidth = true }: Props) {
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<Settled | null>(null);
  // A person already chosen stays visible even when a later search no longer lists them.
  const [chosen, setChosen] = useState<SourcingOwnerOption | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), search.trim() === term ? 0 : SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search, term]);

  // The answer on screen is loading until a response for the current search (and retry) has arrived.
  const requestKey = `${term}|${attempt}`;
  useEffect(() => {
    const controller = new AbortController();
    salesCrmRequirementsApi.sourcingOwners({ search: term || undefined, limit: PAGE_LIMIT }, controller.signal)
      .then((options) => { if (!controller.signal.aborted) setSettled({ key: requestKey, options }); })
      .catch(() => { if (!controller.signal.aborted) setSettled({ key: requestKey, options: null }); });
    return () => controller.abort();
  }, [term, attempt, requestKey]);
  const load: Load = !settled || settled.key !== requestKey ? { state: "loading" } : settled.options ? { state: "ready", options: settled.options } : { state: "error" };

  const options = load.state === "ready" ? load.options : [];
  const selectedMissing = value && chosen && chosen.id === value && !options.some((option) => option.id === value);
  const searchId = `${id}-search`;
  const statusId = `${id}-status`;

  let status: string | null = null;
  if (load.state === "loading") status = "Loading people who can do sourcing work…";
  else if (load.state === "ready" && options.length === 0) status = term ? `No eligible person matches “${term}”.` : "No one is eligible for sourcing work right now. The requirement will be created without a fulfilment owner.";
  else if (load.state === "ready" && options.length >= PAGE_LIMIT) status = `Showing the first ${PAGE_LIMIT}. Type a name to narrow the list.`;

  return (
    <div className={`${ui["ui-form-group"]} ${fullWidth ? styles["lead-activity-full-span"] : ""}`} style={{ marginBottom: 0 }}>
      <label className={ui["ui-label"]} htmlFor={id}>{label}</label>
      <input
        id={searchId}
        type="search"
        className={ui["ui-input"]}
        style={{ minHeight: 44 }}
        placeholder="Search people by name"
        aria-label={`Search ${label}`}
        autoComplete="off"
        maxLength={100}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <div aria-busy={load.state === "loading"}>
      <SearchableSelect
        id={id}
        className={`${ui["ui-select"]} ${error ? styles["lead-field-error-input"] : ""}`}
        style={{ marginTop: 6 }}
        value={value}
        aria-describedby={status || load.state === "error" ? statusId : undefined}
        disabled={load.state === "loading" && !value}
        onChange={(event) => {
          const picked = options.find((option) => option.id === event.target.value) ?? null;
          setChosen(picked);
          onChange(event.target.value);
        }}
      >
        <option value="">No fulfilment owner (open to anyone doing sourcing work)</option>
        {selectedMissing ? <option value={value}>{chosen!.name}</option> : null}
        {options.map((option) => (
          <option key={option.id} value={option.id}>{option.department ? `${option.name} · ${option.department}` : option.name}</option>
        ))}
      </SearchableSelect>
      </div>
      <div id={statusId} aria-live="polite">
        {load.state === "error" ? (
          <div role="alert" className={styles["lead-field-error-text"]}>
            The list of people could not be loaded.{" "}
            <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} style={{ minHeight: 44 }} onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </div>
        ) : status ? <div className={styles["lead-gated-note"]} style={{ marginTop: 4 }}>{status}</div> : null}
      </div>
      {error && <div className={styles["lead-field-error-text"]}>{error}</div>}
    </div>
  );
}
