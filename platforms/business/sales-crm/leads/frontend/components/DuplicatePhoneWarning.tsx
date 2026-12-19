"use client";

import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useAuth } from "@apex/sales-crm-shared";
import { salesCrmLeadsApi } from "@apex/sales-crm-shared/api";
import styles from "../styles/leads.module.css";

type Result = Awaited<ReturnType<typeof salesCrmLeadsApi.checkIdentity>>;
type IdentityField = "phone" | "email" | "linkedin";
const FIELD_LABEL: Record<IdentityField, string> = { phone: "phone number", email: "email", linkedin: "LinkedIn URL" };
type Check = { phone: string; userId: string; state: "checking" | "ready" | "failed"; result?: Result };

export function useDuplicatePhoneCheck(phone: string, valid: boolean, field: IdentityField = "phone") {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const [check, setCheck] = useState<Check | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!valid || !phone || !userId) return;
    let current = true;
    const controller = new AbortController();
    setCheck({ phone, userId, state: "checking" });
    const timer = window.setTimeout(async () => {
      try {
        const result = await salesCrmLeadsApi.checkIdentity(phone, controller.signal, ...(field === "phone" ? [] : [field] as const));
        if (current) setCheck({ phone, userId, state: "ready", result });
      } catch {
        if (current) setCheck({ phone, userId, state: "failed" });
      }
    }, 400);
    return () => { current = false; controller.abort(); window.clearTimeout(timer); };
  }, [phone, valid, userId, attempt, field]);
  const visible = valid && phone && check?.phone === phone && check.userId === userId ? check : null;
  return { field, check: visible, duplicate: Boolean(visible?.result?.duplicate), retry: () => setAttempt(n => n + 1) };
}

export default function DuplicatePhoneWarning({ id, lookup }: { id: string; lookup: ReturnType<typeof useDuplicatePhoneCheck> }) {
  const { check } = lookup;
  const label = FIELD_LABEL[lookup.field];
  if (!check) return null;
  if (check.state === "checking") return <p id={id} role="status" className={styles["lead-text-muted"]}>Checking {label}…</p>;
  if (check.state === "failed") return <div id={id} role="alert" className={styles["lead-duplicate-warning"]}>Could not check this {label}. <button type="button" onClick={lookup.retry}>Try again</button></div>;
  if (!check.result?.duplicate) return null;
  return <div id={id} role="alert" className={styles["lead-duplicate-warning"]}>
    <strong><AlertTriangle size={16} aria-hidden="true" /> This {label} already exists.</strong>
    {(check.result.matches ?? []).map(match => <dl key={match.leadId}>
      <div><dt>Lead:</dt><dd>{match.leadName || "Name not recorded"}</dd></div>
      <div><dt>Owner:</dt><dd>{match.ownerName || "Owner not recorded"}</dd></div>
      <div><dt>Stage:</dt><dd>{match.stage || "Stage not recorded"}</dd></div>
    </dl>)}
  </div>;
}
