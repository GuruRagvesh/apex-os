"use client";

import type { ComponentProps } from "react";
import SharedMultiSelect, { type MultiOption } from "@apex/sales-crm-shared/components/MultiSelect";
import styles from "../../styles/lead-reports.module.css";

export type { MultiOption };

/** The report pages' multi-select: the shared one, with the report field and label styles (so the blue header can restyle them). */
export default function MultiSelect(props: ComponentProps<typeof SharedMultiSelect>) {
  return <SharedMultiSelect allowNone {...props} classes={{ root: styles.field, label: styles.fieldLabel, ...props.classes }} />;
}
