# Recovery archive for 36 retired branch candidates

This archive preserves the changes from the 36 source branches previously held for review. It does **not** apply their old security, payroll, attendance, UI or unfinished changes to the running application. It does not claim that these changes were merged into application code.

Archive branch: `Staging-Copy`. Base: `ca1c79f8e96399c9443723723dcba1ab8916d9fc`. The source branches remain until the archive PR is reviewed, merged to staging and verified. No branch deletion is authorized by this commit alone.

## Contents and verification

Each branch has an exact net snapshot patch from its merge base to its saved tip, plus a mailbox series for its branch-only non-merge commits. The snapshot includes the net effect of merge resolutions that a mailbox series can omit. The manifest records full source IDs, parents, authors, changed paths and SHA-256 checksums.

All 36 snapshot patches were applied to independent temporary Git indexes at their recorded bases. Each recovered tree matched its original source-tip tree exactly. Historical authors and commit messages inside the mailbox files are recovery data; the new archive commit uses Sonali's requested identity.

The separately verified Git bundle retained by the cleanup audit preserves original branch-reachable history. That binary backup is not committed here. Mailbox files and the manifest do not recreate original merge topology by themselves.

| Source branch | Saved tip | Branch-only commits | Recovery files |
|---|---|---:|---|
| `backup/feat/a0-neutral-baseline-2026-12-08` | `514c9ecbe033` | 4 | [Snapshot](patches/backup__feat__a0-neutral-baseline-2026-12-08.patch) · [Commit series](commit-series/backup__feat__a0-neutral-baseline-2026-12-08.mbox) |
| `backup/feat/archive-unlinks-connections-2026-12-08` | `ded3451fe07d` | 1 | [Snapshot](patches/backup__feat__archive-unlinks-connections-2026-12-08.patch) · [Commit series](commit-series/backup__feat__archive-unlinks-connections-2026-12-08.mbox) |
| `backup/feature/attendance-settings-control-center-2026-12-08` | `6fbac3e2ca3a` | 43 | [Snapshot](patches/backup__feature__attendance-settings-control-center-2026-12-08.patch) · [Commit series](commit-series/backup__feature__attendance-settings-control-center-2026-12-08.mbox) |
| `backup/fix/backend-memory-headroom-2026-12-08` | `61375633f8f5` | 1 | [Snapshot](patches/backup__fix__backend-memory-headroom-2026-12-08.patch) · [Commit series](commit-series/backup__fix__backend-memory-headroom-2026-12-08.mbox) |
| `codex/policy-center-validation-20261117` | `fc769734821c` | 4 | [Snapshot](patches/codex__policy-center-validation-20261117.patch) · [Commit series](commit-series/codex__policy-center-validation-20261117.mbox) |
| `codex/popup-modal-policy-staging` | `3cf4246e1ca4` | 3 | [Snapshot](patches/codex__popup-modal-policy-staging.patch) · [Commit series](commit-series/codex__popup-modal-policy-staging.mbox) |
| `codex/sonalikarveer-ci-single-pr-checks` | `926f7a0a417f` | 3 | [Snapshot](patches/codex__sonalikarveer-ci-single-pr-checks.patch) · [Commit series](commit-series/codex__sonalikarveer-ci-single-pr-checks.mbox) |
| `docs/insights-threshold-approvals` | `ee863f5b64b4` | 1 | [Snapshot](patches/docs__insights-threshold-approvals.patch) · [Commit series](commit-series/docs__insights-threshold-approvals.mbox) |
| `docs/knowledge-base-recovery` | `d77cf6262eec` | 2 | [Snapshot](patches/docs__knowledge-base-recovery.patch) · [Commit series](commit-series/docs__knowledge-base-recovery.mbox) |
| `feat/attendance-trust-indicators` | `6f6f006a0c33` | 1 | [Snapshot](patches/feat__attendance-trust-indicators.patch) · [Commit series](commit-series/feat__attendance-trust-indicators.mbox) |
| `feat/data-health-panel` | `f56bc0847e9c` | 1 | [Snapshot](patches/feat__data-health-panel.patch) · [Commit series](commit-series/feat__data-health-panel.mbox) |
| `feat/hr-assets-register-fields` | `ef0c689ce675` | 1 | [Snapshot](patches/feat__hr-assets-register-fields.patch) · [Commit series](commit-series/feat__hr-assets-register-fields.mbox) |
| `feat/kpi-review-backlog-ages` | `0de9f746aad6` | 1 | [Snapshot](patches/feat__kpi-review-backlog-ages.patch) · [Commit series](commit-series/feat__kpi-review-backlog-ages.mbox) |
| `fix/analytics-list-truncation` | `8a550966b83c` | 1 | [Snapshot](patches/fix__analytics-list-truncation.patch) · [Commit series](commit-series/fix__analytics-list-truncation.mbox) |
| `fix/finalize-catch-up` | `d2ab58ba1044` | 1 | [Snapshot](patches/fix__finalize-catch-up.patch) · [Commit series](commit-series/fix__finalize-catch-up.mbox) |
| `fix/insights-attendance-worked-days-off` | `dcdc73782b39` | 2 | [Snapshot](patches/fix__insights-attendance-worked-days-off.patch) · [Commit series](commit-series/fix__insights-attendance-worked-days-off.mbox) |
| `fix/kpi-completion-time` | `272b3d8a78e6` | 3 | [Snapshot](patches/fix__kpi-completion-time.patch) · [Commit series](commit-series/fix__kpi-completion-time.mbox) |
| `fix/kpi-overdue-project-health` | `6c84830fedca` | 2 | [Snapshot](patches/fix__kpi-overdue-project-health.patch) · [Commit series](commit-series/fix__kpi-overdue-project-health.mbox) |
| `fix/kpi-reporting-week` | `a3f9bd1e1158` | 4 | [Snapshot](patches/fix__kpi-reporting-week.patch) · [Commit series](commit-series/fix__kpi-reporting-week.mbox) |
| `fix/kpi-rework-rate` | `ef8b4b347c95` | 1 | [Snapshot](patches/fix__kpi-rework-rate.patch) · [Commit series](commit-series/fix__kpi-rework-rate.mbox) |
| `fix/kpi-ticket-completion` | `2672ca3521d0` | 1 | [Snapshot](patches/fix__kpi-ticket-completion.patch) · [Commit series](commit-series/fix__kpi-ticket-completion.mbox) |
| `fix/leave-approval-reevaluates-attendance` | `a853352dfc14` | 1 | [Snapshot](patches/fix__leave-approval-reevaluates-attendance.patch) · [Commit series](commit-series/fix__leave-approval-reevaluates-attendance.mbox) |
| `fix/payroll-preview-read-only` | `97039e1e9bc4` | 1 | [Snapshot](patches/fix__payroll-preview-read-only.patch) · [Commit series](commit-series/fix__payroll-preview-read-only.mbox) |
| `fix/payroll-register-reconciliation` | `da761d5f6ab2` | 2 | [Snapshot](patches/fix__payroll-register-reconciliation.patch) · [Commit series](commit-series/fix__payroll-register-reconciliation.mbox) |
| `fix/ticket-sla-integrity` | `6a9dab9466cb` | 1 | [Snapshot](patches/fix__ticket-sla-integrity.patch) · [Commit series](commit-series/fix__ticket-sla-integrity.mbox) |
| `fix/ticket-websocket-scope` | `3be0a5525233` | 1 | [Snapshot](patches/fix__ticket-websocket-scope.patch) · [Commit series](commit-series/fix__ticket-websocket-scope.mbox) |
| `fix/unreported-absence-processing-mode` | `06a4d7bc7daf` | 1 | [Snapshot](patches/fix__unreported-absence-processing-mode.patch) · [Commit series](commit-series/fix__unreported-absence-processing-mode.mbox) |
| `fix/workday-auto-close-reliability` | `bff832b3e567` | 1 | [Snapshot](patches/fix__workday-auto-close-reliability.patch) · [Commit series](commit-series/fix__workday-auto-close-reliability.mbox) |
| `integration/p0-analytics` | `a7ab303667de` | 6 | [Snapshot](patches/integration__p0-analytics.patch) · [Commit series](commit-series/integration__p0-analytics.mbox) |
| `security/change-request-unresolved-approver` | `bbc083fb5241` | 2 | [Snapshot](patches/security__change-request-unresolved-approver.patch) · [Commit series](commit-series/security__change-request-unresolved-approver.mbox) |
| `security/hierarchy-scope-resolver` | `b9da471e18aa` | 1 | [Snapshot](patches/security__hierarchy-scope-resolver.patch) · [Commit series](commit-series/security__hierarchy-scope-resolver.mbox) |
| `security/hierarchy-summary-exposure` | `b453b4433675` | 1 | [Snapshot](patches/security__hierarchy-summary-exposure.patch) · [Commit series](commit-series/security__hierarchy-summary-exposure.mbox) |
| `security/s2-leave-approver-only` | `b4ef197c1fa8` | 2 | [Snapshot](patches/security__s2-leave-approver-only.patch) · [Commit series](commit-series/security__s2-leave-approver-only.mbox) |
| `security/super-admin-guard-and-reset-codes` | `282751501cb4` | 2 | [Snapshot](patches/security__super-admin-guard-and-reset-codes.patch) · [Commit series](commit-series/security__super-admin-guard-and-reset-codes.mbox) |
| `security/ticket-visibility` | `f3571e6fd20c` | 1 | [Snapshot](patches/security__ticket-visibility.patch) · [Commit series](commit-series/security__ticket-visibility.mbox) |
| `test/docs-only-required-checks` | `e002e88c9768` | 1 | [Snapshot](patches/test__docs-only-required-checks.patch) · [Commit series](commit-series/test__docs-only-required-checks.mbox) |

## Recover one branch later

1. Read its manifest entry and copy the selected snapshot patch outside the checkout before switching commits. Verify its SHA-256 against the manifest.
2. In a separate clean worktree, create a recovery branch at the entry's exact `snapshot_merge_base`. This base remains in the source ancestry.
3. Apply the copied patch with `git apply --index --binary <copied-patch>`. The index tree from `git write-tree` must equal `source_tree` in the manifest.
4. Review and commit the recovered content with the correct human identity. Port only reviewed, still-needed changes onto current staging through a new PR; do not blindly merge an old snapshot.
5. To reconstruct individual non-merge commits, use the mailbox series in another clean recovery worktree and review any conflicts. Use the offline Git bundle if original commit IDs and complete merge history are needed.

## Before deleting the source branches

- Merge this archive PR only after review and the required checks.
- Verify every recovery file and full source-tip mapping is reachable from staging after the merge. Keep the independent bundle and its checksum.
- Recheck all 36 remote tips and open PR dependencies. Changed or newly used branches require another review.
- Then execute only the explicitly approved source-branch deletion list, recording that the work was archived rather than activated in application code. Keep main, staging and active PR branches.
