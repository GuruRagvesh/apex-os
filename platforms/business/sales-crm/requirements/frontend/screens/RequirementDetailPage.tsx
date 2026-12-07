"use client";

import { useParams } from "next/navigation";
import { NotFoundPanel } from "@apex/sales-crm-shared";
import RequirementDetail from "./RequirementDetail";
import styles from "../styles/requirements.module.css";

/** The requirement page (`/sales-crm/requirements-sourcing/:id`): reads the id from the route and shows the requirement. */
export default function RequirementDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  if (!id) return <div className={styles["req-page"]}><NotFoundPanel title="Requirement not found" message="There is no requirement at this address." /></div>;
  return <RequirementDetail requirementId={id} />;
}
