"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import { classifyCrmError, type ClientTrainerMapping } from "@apex/sales-crm-shared";
import { salesCrmClientsApi, useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import CrmDialog from "@apex/sales-crm-shared/components/CrmDialog";
import { trainerRateKind } from "@apex/sales-crm-shared";
import { contactName, formatMoney, uniqueLocations } from "../lib/client-view";
import styles from "../styles/clients.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const closeFooter = (onClose: () => void) => (
  <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={onClose}>Close</button>
);

export function ClientLocationsDialog({ locations, onClose }: { locations: readonly string[]; onClose: () => void }) {
  const list = uniqueLocations(locations);
  return (
    <CrmDialog id="client-locations" title="Client locations" onClose={onClose} kind="info" requiredAction="clients.view" footer={closeFooter(onClose)}>
      {list.length === 0 ? (
        <p className={styles["clients-muted"]}>No locations recorded.</p>
      ) : (
        <ul className={styles["clients-list"]}>
          {list.map((location, index) => (
            <li key={`${location}-${index}`} className={styles["clients-aside-line"]}>
              <MapPin size={14} aria-hidden="true" />
              <span>{location}</span>
              {index === 0 && <span className={styles["clients-chip"]}>Head office</span>}
            </li>
          ))}
        </ul>
      )}
    </CrmDialog>
  );
}

export function ClientContactsDialog({ clientId, userId, onClose }: { clientId: string; userId: string; onClose: () => void }) {
  const query = useQuery({
    queryKey: ["sales-crm", "client-contacts", userId, clientId],
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => salesCrmClientsApi.contacts(clientId, signal),
  });
  return (
    <CrmDialog id="client-contacts" title="Contacts" subtitle="People at this company, primary contact first" onClose={onClose} kind="info" requiredAction="clients.view" footer={closeFooter(onClose)}>
      {query.isPending && <p role="status">Loading contacts…</p>}
      {query.isError && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{classifyCrmError(query.error).message}</div>}
      {query.data && query.data.length === 0 && <p className={styles["clients-muted"]}>No contacts recorded.</p>}
      {query.data && query.data.length > 0 && (
        <ul className={styles["clients-list"]}>
          {query.data.map((contact) => (
            <li key={contact.id} className={styles["clients-item"]}>
              <div className={styles["clients-item-head"]}>
                <strong>{contactName(contact) || "Unnamed contact"}</strong>
                {contact.isPrimary && <span className={styles["clients-chip"]}>Primary</span>}
              </div>
              <div className={styles["clients-muted"]}>{contact.designation || "Contact"}{contact.department ? ` · ${contact.department}` : ""}</div>
              <div>{contact.email || "No email"}</div>
              <div>{contact.phone || "No phone"}</div>
            </li>
          ))}
        </ul>
      )}
    </CrmDialog>
  );
}

/** The trainers empanelled with this client. A trainer's rate follows the trainer rule: "Hidden" when the server withheld it. */
export function ClientTrainersDialog({ trainers, onClose }: { trainers: ClientTrainerMapping[]; onClose: () => void }) {
  const canOpenTrainers = (useSalesCrmAccess((state) => state.entitlement?.actions) ?? []).includes("trainers.view");
  return (
    <CrmDialog id="client-trainers" title="Empanelled trainers" onClose={onClose} kind="info" requiredAction="clients.view" footer={closeFooter(onClose)}>
      {trainers.length === 0 ? (
        <p className={styles["clients-muted"]}>No trainers are empanelled with this client.</p>
      ) : (
        <ul className={styles["clients-list"]}>
          {trainers.map(({ trainer, id }) => {
            const name = `${trainer.firstName} ${trainer.lastName}`.trim();
            return (
              <li key={id} className={styles["clients-item"]}>
                <div className={styles["clients-item-head"]}>
                  {canOpenTrainers ? <Link className={styles["clients-link"]} href={`/sales-crm/trainers/${trainer.id}`}>{name}</Link> : <strong>{name}</strong>}
                  <span className={styles["clients-chip"]}>{trainer.availability.replace(/_/g, " ").toLowerCase()}</span>
                </div>
                <div className={styles["clients-muted"]}>{trainer.technologies.slice(0, 3).join(", ") || "Corporate trainer"}</div>
                <div>Daily rate: {(() => { const kind = trainerRateKind(trainer.canViewRate, trainer.dailyRate); return kind === "value" ? formatMoney(trainer.dailyRate as string) : <span className={styles[kind === "hidden" ? "clients-hidden" : "clients-muted"]}>{kind === "hidden" ? "Hidden" : "Not recorded"}</span>; })()}</div>
              </li>
            );
          })}
        </ul>
      )}
    </CrmDialog>
  );
}
