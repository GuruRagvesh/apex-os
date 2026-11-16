"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ForbiddenPanel } from "@apex/sales-crm-shared";
import { useSalesCrmAccess } from "@apex/sales-crm-shared/api";
import FulfilledRequirements from "./FulfilledRequirements";
import SourcingQueue from "./SourcingQueue";
import styles from "../styles/requirements.module.css";

type View = "sourcing" | "fulfilled";

/**
 * The Requirements and Sourcing page (`/sales-crm/requirements-sourcing`): the sourcing queue and the fulfilled list as two
 * views of one page (`?view=fulfilled`). Which views a person sees comes from their entitlement; each screen still asks
 * the server and shows its own forbidden state, so a link to a view they may not open fails safely.
 */
export default function RequirementsHub() {
  const actions = useSalesCrmAccess((state) => state.entitlement?.actions) ?? [];
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const canSource = actions.includes("sourcing.work");
  const canFulfilled = actions.includes("delivery.work") || actions.includes("requirements.manage");
  if (!canSource && !canFulfilled) {
    return <div className={styles["req-page"]}><ForbiddenPanel title="Requirements are not part of your Sales CRM access" message="Ask your manager or an administrator if you need to work on requirements." /></div>;
  }
  const requested = params?.get("view");
  const view: View = requested === "fulfilled" && canFulfilled ? "fulfilled" : requested === "sourcing" && canSource ? "sourcing" : canSource ? "sourcing" : "fulfilled";
  const choose = (next: View) => router.replace(next === "fulfilled" ? `${pathname}?view=fulfilled` : pathname);

  return (
    <div>
      {canSource && canFulfilled && (
        <div className={styles["req-page"]}>
          <div role="group" aria-label="Requirements view" className={styles["req-view-tabs"]}>
            <button type="button" aria-pressed={view === "sourcing"} onClick={() => choose("sourcing")}>Sourcing queue</button>
            <button type="button" aria-pressed={view === "fulfilled"} onClick={() => choose("fulfilled")}>Fulfilled</button>
          </div>
        </div>
      )}
      {view === "fulfilled" ? <FulfilledRequirements /> : <SourcingQueue />}
    </div>
  );
}
