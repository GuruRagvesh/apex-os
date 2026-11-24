"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ErrorPanel, LoadingSkeleton, classifyCrmError } from "@apex/sales-crm-shared";
import { salesCrmRequirementsApi } from "@apex/sales-crm-shared/api";
import { formatMoney } from "@apex/sales-crm-shared/lib/crm-format";
import { trainerRateKind } from "@apex/sales-crm-shared/lib/trainer-rate";
import { mappingStatusLabel } from "../lib/requirement-view";
import styles from "../styles/requirements.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/**
 * The stored top-10 trainer matches (`sourcing.work`). The score is the server's: the screen only orders and shows it.
 * Recalculating replaces the stored list and is safe to repeat. A trainer's daily rate is `null` when the server hid it.
 */
export default function TrainerMatches({ requirementId, userId, mappedIds, onChanged }: { requirementId: string; userId: string; mappedIds: readonly string[]; onChanged: () => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState("");
  const key = ["sales-crm", "requirements", "matches", userId, requirementId];
  const matches = useQuery({ queryKey: key, retry: false, refetchOnWindowFocus: false, queryFn: ({ signal }) => salesCrmRequirementsApi.matches(requirementId, signal) });

  const recalc = useMutation({
    mutationFn: () => salesCrmRequirementsApi.recalculate(requirementId),
    onSuccess: (data) => { setError(""); qc.setQueryData(key, data); onChanged(); },
    onError: (failure) => { const classified = classifyCrmError(failure); if (classified.kind !== "cancelled") setError(classified.message); },
  });
  const select = useMutation({
    mutationFn: (trainerId: string) => salesCrmRequirementsApi.selectTrainer(requirementId, { trainerId }),
    onSuccess: () => { setError(""); void qc.invalidateQueries({ queryKey: key }); onChanged(); },
    onError: (failure) => { const classified = classifyCrmError(failure); if (classified.kind !== "cancelled") setError(classified.message); },
  });

  return (
    <section aria-label="Trainer matches" className={styles["req-form-section"]}>
      <div className={styles["req-section-head"]}>
        <h3>Best matches</h3>
        <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-secondary"]}`} onClick={() => recalc.mutate()} disabled={recalc.isPending}>{recalc.isPending ? "Recalculating…" : "Recalculate"}</button>
      </div>
      {error && <div role="alert" className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>{error}</div>}
      {matches.isPending && <LoadingSkeleton rows={3} label="Loading matches" />}
      {matches.isError && <ErrorPanel title="Matches could not be loaded" message={classifyCrmError(matches.error).message} onRetry={() => void matches.refetch()} />}
      {matches.data && matches.data.length === 0 && <div className={styles["req-empty"]}>No trainer matches this requirement's technologies.</div>}
      {matches.data?.map((match) => {
        const mapped = match.mappingStatus !== null || mappedIds.includes(match.trainer.id);
        return (
          <div className={styles["req-match-row"]} key={match.trainer.id}>
            <div>
              <strong>#{match.rank} {`${match.trainer.firstName} ${match.trainer.lastName}`.trim()}</strong>
              <div className={styles["req-muted"]}>
                {match.matchPercent}% match · {match.matchedTechnologies.join(", ") || "No technologies matched"}
                {match.missingTechnologies.length > 0 ? ` · Missing: ${match.missingTechnologies.join(", ")}` : ""}
              </div>
              <div className={styles["req-muted"]}>
                Rate: {(() => { const kind = trainerRateKind(match.trainer.canViewRate, match.trainer.dailyRate); return kind === "value" ? formatMoney(match.trainer.dailyRate as string) : <span className={styles[kind === "hidden" ? "req-hidden" : "req-muted"]}>{kind === "hidden" ? "Hidden" : "Not recorded"}</span>; })()}
                {match.previouslyEmpaneledForClient ? " · Empanelled for this client" : ""}
              </div>
            </div>
            <span className={styles["req-score"]} aria-label={`Score ${match.matchScore}`}>{match.matchScore.toLocaleString()}</span>
            {mapped ? (
              <span className={styles["req-chip"]}>{match.mappingStatus ? mappingStatusLabel(match.mappingStatus) : "Added"}</span>
            ) : (
              <button type="button" className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={() => select.mutate(match.trainer.id)} disabled={select.isPending}>Select</button>
            )}
          </div>
        );
      })}
    </section>
  );
}
