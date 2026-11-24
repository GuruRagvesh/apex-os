import { formatMoney } from "@apex/sales-crm-shared/lib/crm-format";
import { trainerRateKind } from "@apex/sales-crm-shared/lib/trainer-rate";
import styles from "../styles/trainers.module.css";

/** A trainer's daily rate as the server allows this person to see it: the value, "Not recorded", or "Hidden". */
export function RateText({ canViewRate, dailyRate }: { canViewRate: boolean | undefined; dailyRate: string | null }) {
  const kind = trainerRateKind(canViewRate, dailyRate);
  if (kind === "value") return <strong>{formatMoney(dailyRate as string)}</strong>;
  if (kind === "not-recorded") return <span className={styles["trainers-muted"]}>Not recorded</span>;
  return <span className={styles["trainers-hidden"]}>Hidden</span>;
}
