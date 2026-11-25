"use client";

import type { SalesCrmComposerTemplate } from "@apex/sales-crm-shared/api";
import styles from "./MessageComposer.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

// Adapted from the standalone CRM TemplatePicker: a category filter and a template list for one channel. The list
// comes from the server (active templates only); nothing here renders a template.

const humanize = (key: string) => key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

interface Props {
  idPrefix: string;
  templates: SalesCrmComposerTemplate[];
  category: string;
  onCategory: (category: string) => void;
  selectedId: string | null;
  onSelect: (template: SalesCrmComposerTemplate | null) => void;
  disabled?: boolean;
}

export default function CommunicationTemplatePicker({ idPrefix, templates, category, onCategory, selectedId, onSelect, disabled }: Props) {
  const categories = [...new Set(templates.map((t) => t.category))].sort();
  const visible = templates.filter((t) => !category || t.category === category);
  return (
    <div className={styles.picker}>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor={`${idPrefix}-category`}>Template category</label>
        <select id={`${idPrefix}-category`} className={ui["ui-select"]} value={category} disabled={disabled} onChange={(e) => onCategory(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
        </select>
      </div>
      <div className={ui["ui-form-group"]}>
        <label className={ui["ui-label"]} htmlFor={`${idPrefix}-template`}>Template</label>
        <select
          id={`${idPrefix}-template`}
          className={ui["ui-select"]}
          value={selectedId ?? ""}
          disabled={disabled}
          onChange={(e) => onSelect(templates.find((t) => t.id === e.target.value) ?? null)}
        >
          <option value="">No template (write a message)</option>
          {visible.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
    </div>
  );
}
