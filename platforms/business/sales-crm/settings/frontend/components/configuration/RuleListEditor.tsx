"use client";

import { Select } from "@apex/shared-ui";
import { Plus, Trash2 } from "lucide-react";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";
import styles from "../../styles/settings.module.css";
import { newRuleId, splitList, type RuleKind } from "../../lib/config-fields";

interface RuleListEditorProps {
  kind: RuleKind;
  rules: Array<Record<string, unknown>>;
  disabled: boolean;
  onChange: (rules: Array<Record<string, unknown>>) => void;
}

/** One editor for every rule list: a card per rule with the fields its schema lists. */
export default function RuleListEditor({ kind, rules, disabled, onChange }: RuleListEditorProps) {
  const update = (index: number, key: string, value: unknown) => onChange(rules.map((rule, i) => (i === index ? { ...rule, [key]: value } : rule)));
  const add = () => onChange([...rules, { id: newRuleId(kind.key.replace(/_/g, "-"), rules), ...kind.blank() }]);
  const remove = (index: number) => onChange(rules.filter((_, i) => i !== index));

  return (
    <fieldset className={styles["wp18-fieldset"]} disabled={disabled}>
      <legend className={styles["wp18-legend"]}>{kind.title} <span className={styles["wp18-muted"]}>({rules.length}/{kind.max})</span></legend>
      {rules.length === 0 && <p className={styles["wp18-muted"]}>None yet.</p>}
      {rules.map((rule, index) => (
        <div key={String(rule.id ?? index)} className={styles["wp18-rule-card"]} role="group" aria-label={`${kind.title} ${index + 1}`}>
          <div className={styles["wp18-rule-grid"]}>
            {kind.fields.map((field) => {
              const id = `${kind.key}-${index}-${field.key}`;
              const value = rule[field.key];
              if (field.type === "boolean") {
                return (
                  <label key={field.key} className={styles["wp18-check"]} htmlFor={id}>
                    <input id={id} type="checkbox" checked={Boolean(value)} onChange={(event) => update(index, field.key, event.target.checked)} /> {field.label}
                  </label>
                );
              }
              return (
                <div key={field.key} className={`${ui["ui-form-group"]} ${styles["wp18-field"]}`}>
                  <label className={ui["ui-label"]} htmlFor={id}>{field.label}</label>
                  {field.type === "select" ? (
                    <Select id={id} className="w-full" triggerClassName={ui["ui-select"]} value={String(value ?? "")} onChange={(event) => update(index, field.key, event.target.value)}>
                      {field.options?.map((option) => <option key={option} value={option}>{option}</option>)}
                    </Select>
                  ) : field.type === "number" ? (
                    <input id={id} type="number" className={ui["ui-input"]} min={field.min} max={field.max} value={Number(value ?? 0)} onChange={(event) => update(index, field.key, event.target.value === "" ? 0 : Number(event.target.value))} />
                  ) : field.type === "list" ? (
                    <input id={id} className={ui["ui-input"]} placeholder={field.placeholder} value={Array.isArray(value) ? value.join(", ") : ""} onChange={(event) => update(index, field.key, splitList(event.target.value))} />
                  ) : (
                    <input id={id} className={ui["ui-input"]} maxLength={200} value={String(value ?? "")} onChange={(event) => update(index, field.key, event.target.value)} />
                  )}
                </div>
              );
            })}
          </div>
          <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-ghost"]} ${styles["wp18-touch"]}`} onClick={() => remove(index)} aria-label={`Remove ${kind.title.toLowerCase()} ${index + 1}`}>
            <Trash2 size={16} aria-hidden="true" /> Remove
          </button>
        </div>
      ))}
      <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]} ${styles["wp18-touch"]}`} onClick={add} disabled={rules.length >= kind.max}>
        <Plus size={16} aria-hidden="true" /> Add {kind.title.toLowerCase().replace(/s$/, "")}
      </button>
    </fieldset>
  );
}
