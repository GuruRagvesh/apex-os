# Development Environment Recovery — 30 Oct 2026

```
Status:       Point-in-time
Date:         2026-10-30
Scope:        Rebuilding the local development environment after the laptop/account change
Environment:  LOCAL
Branch:       docs/knowledge-base-recovery
Commit:       1e653eb8 (base)
Owner:        GuruRagvesh
```

No secrets, connection strings or personal data are recorded here.

## Recovery sources

| Source | Location | State |
| --- | --- | --- |
| GitHub | `GuruRagvesh/apex-os` | Current source of truth; **publicly readable** as of this date |
| Git bundle | Company OneDrive, `apex os/01_APEX_OS_COMPLETE_RECOVERY/git-recovery/nexus-app-full-2026-10-22.bundle` | 17,565,293 bytes; SHA-256 `d5b63bc4c4e2df05604105ab6477f02fdd78c683200c8208f09d37c3a2b804a3` (matches); 152 refs, 60 local branches; `fsck --full` clean |
| Uncommitted worktree work | `…/dirty-worktree-evidence/<worktree>/` (8 worktrees: base commit, tracked patch, untracked tarball) and `…/worktree-snapshots/` (3 full copies) | Present; not yet re-applied |
| Restore instructions | `…/README_RESTORE_GIT.txt`, `…/BRANCH_STATUS_vs_GITHUB_2026-10-23.txt` | Present |
| Encrypted confidential archive | `apex os/07_ENCRYPTED_CONFIDENTIAL/encrypted-archives-only/` | **Empty.** The production dump, HR/payroll workbooks, environment files and AI-session history were never uploaded. They exist only on the previous laptop, if it has not been reset. |
| Claude Code configuration | `apex os/03_CLAUDE_CODE_CODEX/configurations/` | Present (settings, skills, plugin list) |

## What was done

1. Installed Git 2.56.0 and Node.js 26.13.0 LTS (npm 11.20.0) with `winget`.
2. Verified the bundle hash, mirror-cloned it to `C:\src\nexus-app.git`, and ran `git fsck --full` (clean).
3. Cloned the mirror to `C:\src\nexus-app`; added `github` as a second remote and fetched it into `refs/remotes/github/*` (no local ref overwritten).
4. Created local `main` tracking `github/main` (`1e653eb8`).

## Findings

- `github/main` is **301 commits ahead** of the bundle's `main`; development continued after 22 Oct.
- The bundle holds about 10 branches with commits not reachable from any GitHub branch, chiefly `feature/attendance-settings-control-center` and `release/attendance-vnext-rc*`. Whether that work was re-applied under other names has not been checked.
- One bundle `main` commit has no equivalent on GitHub: `6594695` ("Write the staging runbook…").
- The repository declares no Node `engines`; the version Render uses is unverified.

## Remaining actions

| # | Action | Owner |
| --- | --- | --- |
| 1 | Make the GitHub repository private | Repository owner |
| 2 | If the previous laptop still exists, do not reset it; finish the encrypted archive upload | Repository owner |
| 3 | `gh auth login`; set Git `user.name` / `user.email` | Repository owner |
| 4 | Restore Render and Vercel dashboard access; record service → branch → database mapping (names only) | Repository owner |
| 5 | Provide a read-only database URL outside the repository when authorized | Repository owner |
| 6 | Install `psql`; run `npm ci` in `backend/` and `frontend/` when builds are needed | Developer |
| 7 | Decide where bundle-only branches and commit `6594695` should live (after step 1) | Repository owner |
