import type { ReactNode } from "react";
import styles from "../styles/trainers.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface TrainerFieldProps {
  id: string;
  label: string;
  /** Written as text next to the label so required is never colour alone. */
  required?: boolean;
  error?: string;
  hint?: string;
  children: (props: { id: string; "aria-invalid": boolean; "aria-describedby": string | undefined; className: string }) => ReactNode;
}

/** A labelled field with its error text wired to the control (aria-invalid + aria-describedby). */
export default function TrainerField({ id, label, required, error, hint, children }: TrainerFieldProps) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={ui["ui-form-group"]}>
      <label className={ui["ui-label"]} htmlFor={id}>
        {label}
        {required ? " (required)" : ""}
      </label>
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": describedBy, className: `${ui["ui-input"]} ${error ? styles["trainers-field-invalid"] : ""}` })}
      {error ? (
        <div id={`${id}-error`} role="alert" className={styles["trainers-field-error"]}>{error}</div>
      ) : hint ? (
        <div id={`${id}-hint`} className={styles["trainers-hint"]}>{hint}</div>
      ) : null}
    </div>
  );
}
