# Security blocker (HIGH): plaintext passwords in the standalone CRM repository

Status: OPEN. Found 2026-11-23 while reading the standalone CRM source for access-parity evidence. Separate from the Sales CRM
membership and access work. This document records metadata only: no password value appears here or anywhere in the Apex repository,
and none was copied, used, tested, deleted or rotated.

## What was found

| Item | Finding |
|---|---|
| File | `C:\Users\LENOVO\Downloads\Pre_Sales_CRM\backend\scripts\provision-users.ts` (10,498 bytes, modified 2026-08-05) |
| Inside the Apex OS repository? | No. It is in the separate standalone repository `Pre_Sales_CRM` (its own Git repo). The Apex repository does not contain it, and a search of the Apex repository for the same literal pattern found nothing. |
| Tracked by Git? | Yes (`backend/scripts/provision-users.ts`). |
| In Git history? | Yes. 7 commits touched the file; 4 of those revisions contain `"password"` fields. The file is reachable from 6 branches. |
| Remotes | Two GitHub remotes are configured (`GuruRagvesh/Pre_Sales_CRM`, `sononalikarveer/Pre_Sales_CRM`). Their visibility (public or private) was NOT checked. |
| Scope | 11 password fields, one per provisioned user (including the Super Admin and Admin). All 11 are distinct. 10 of the 11 follow one predictable pattern (`<FirstName>@2026`); 1 follows a different pattern. |
| Other copies | A compiled copy (`backend/dist/scripts/provision-users.js`) and `backend/.env` also match the same pattern. Both are untracked and git-ignored; `backend/.env` has no history in Git. |
| How they are used | The script hashes each password (argon2) before storing it, and accepts a replacement user list through `PROVISION_USERS_JSON`. The literals are the built-in defaults for provisioning. |
| Real/current or historical? | Cannot be determined from the repository. They look like provisioning defaults chosen in 2026 (predictable pattern, dated file), and the old CRM's users were provisioned with them. The CRM passwords were not imported into Apex (Apex login is separate), but the old hosted CRM may still accept them. Testing that would mean using the credentials, which was not done. Treat them as possibly valid. |

## Why it is HIGH

A predictable password for a Super Admin and an Admin account of a system that holds customer data, committed to a repository with
remotes on a code-hosting service, and present in history, is a credential exposure even if the repository is private.
Anyone with read access to the repository, a clone, a fork, a backup, or the hosting service's cached history has them.

## Required actions (none performed; each needs separate approval)

1. Remove the literals from the source and from Git history (and from any fork, mirror, clone or CI cache) through an approved
   process; replace them with a generated, per-environment secret supplied at run time. History rewriting is a coordinated,
   destructive operation: it needs its own approval and a plan.
2. Rotate every credential that may still be valid: all 11 listed accounts in the old hosted CRM, and any account anywhere that
   reused the pattern. Do not use the old values to confirm validity; rotation makes that unnecessary.
3. Run a secret scan (for example gitleaks or trufflehog) over the whole standalone repository and its history, and over the Apex
   repository and its history, and record the result.
4. Verify that no production account (old CRM, Apex OS, email, hosting, database) still accepts the old values, using the
   identity provider's own tooling (password-age or forced-reset reports), not by trying the passwords.
5. Check the two GitHub repositories' visibility, collaborators and forks, and revoke access that is not needed.
6. Add a pre-commit and CI secret check so a literal password in a provisioning script cannot be committed again.

## Not part of this slice

No history rewrite, no credential rotation, no file deletion and no login attempt was made. The Sales CRM access work used only
non-credential fields (role, department, functions) from this file, with the password lines filtered out.
