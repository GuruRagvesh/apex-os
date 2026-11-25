"use client";

import { useQuery } from "@tanstack/react-query";
import { ErrorPanel, ForbiddenPanel, LoadingSkeleton, classifyCrmError } from "@apex/sales-crm-shared";
import {
  salesCrmCommunicationsApi,
  type SalesCrmCommunicationChannel,
  type SalesCrmCommunicationStatusView,
} from "@apex/sales-crm-shared/api";
import styles from "../styles/settings.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

const CHANNELS: Array<{ key: SalesCrmCommunicationChannel; label: string }> = [
  { key: "email", label: "Outlook Email Integration" },
  { key: "whatsapp", label: "WhatsApp Business" },
  { key: "teams", label: "Teams Internal Messaging" },
];

/** LIVE delivery is deliberately unavailable in WP-19; an unexpected value therefore fails closed to LOG_ONLY. */
function displayedMode(mode: unknown): "DISABLED" | "LOG_ONLY" {
  return mode === "DISABLED" ? "DISABLED" : "LOG_ONLY";
}

function modeText(mode: "DISABLED" | "LOG_ONLY"): string {
  return mode === "DISABLED" ? "Messaging is turned off" : "Messages are logged in CRM and are not sent";
}

function channelMode(status: SalesCrmCommunicationStatusView, channel: SalesCrmCommunicationChannel): "DISABLED" | "LOG_ONLY" {
  return displayedMode(status.channels?.find((item) => item.channel === channel)?.mode ?? status.mode);
}

interface Props {
  userId: string;
}

/** WP-19 R1: safe, read-only mode display. It never reads provider configuration or sends a message. */
export default function Integrations({ userId }: Props) {
  const status = useQuery({
    queryKey: ["sales-crm", "settings", userId, "communication-status"],
    queryFn: ({ signal }) => salesCrmCommunicationsApi.status(signal),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });

  if (status.isPending) return <LoadingSkeleton rows={4} label="Loading integration status" />;
  if (status.error) {
    const error = classifyCrmError(status.error);
    if (error.kind === "forbidden" || error.kind === "session") {
      return <ForbiddenPanel title="Integration status is unavailable" message={error.message} />;
    }
    return <ErrorPanel title="Integration status could not be loaded" message={error.message} onRetry={() => void status.refetch()} />;
  }

  const data = status.data;
  const overall = displayedMode(data?.mode);

  return (
    <section className={ui["ui-card"]} aria-labelledby="wp19-integrations-title">
      <header className={styles["wp18-tab-header"]}>
        <div>
          <h2 id="wp19-integrations-title" className={ui["ui-card-title"]}>Communication integrations</h2>
          <p className={ui["ui-card-subtitle"]}>Read-only operating status for Sales CRM communication activity.</p>
        </div>
        <span className={`${ui["ui-badge"]} ${overall === "DISABLED" ? ui["ui-badge-warning"] : ui["ui-badge-success"]}`}>
          {overall === "DISABLED" ? "Disabled" : "Log only"}
        </span>
      </header>

      <p role="status" className={`${ui["ui-notice"]} ${overall === "DISABLED" ? ui["ui-notice-warning"] : ui["ui-notice-info"]}`}>
        {modeText(overall)}. This version records communication activity only. It does not send email, WhatsApp or Teams messages.
      </p>

      <div className={styles["wp18-link-grid"]} aria-label="Communication channel status">
        {CHANNELS.map(({ key, label }) => {
          const mode = channelMode(data, key);
          return (
            <section key={key} className={ui["ui-card"]} aria-labelledby={`wp19-channel-${key}`}>
              <div className={ui["ui-card-body"]}>
                <h3 id={`wp19-channel-${key}`} className={ui["ui-card-title"]}>{label}</h3>
                <p className={ui["ui-card-subtitle"]}>{modeText(mode)}.</p>
                <dl className={styles["wp18-detail-list"]}>
                  <dt>Mode</dt><dd>{mode === "DISABLED" ? "Disabled" : "Log only"}</dd>
                  <dt>Live delivery</dt><dd>Not available in this build</dd>
                  <dt>Status</dt><dd>Logged only — not sent</dd>
                </dl>
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}
