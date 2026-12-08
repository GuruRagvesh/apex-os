# HR Management on staging: final click-through checklist

What to click, per role, to accept HR Management (People, Attendance, Assets, My assets and the retirement of the old pages) on **staging**. Each step lists the expected result. Nothing here touches production.

Use test accounts only (made-up names, `@integration.invalid` emails). Do not use a real person's login.

## 0. Before you start

1. **The staging backend and frontend run the latest staging commit.** Redeploy if the final report says a redeploy is needed.
2. **The staging database has every migration.** In the staging backend Render Shell, run `npx prisma migrate status`. Expected: "Database schema is up to date". The newest HR migration is `20261208120000_asset_form_statuses` (form statuses, already applied on staging). #287 also brought `20261130120000_department_photo`, `20261202120000_notification_categories` and `20261203120000_leave_rejection_reason`; `migrate status` shows whether they are applied.
3. **You have four test accounts:**
   - **Super admin**
   - **HR**: the HR flag on, not an admin
   - **Manager**: has at least one direct report, and is the reporting manager of the employee below
   - **Employee**: reports to that manager
4. **Switch state at the start:**
   - `analytics.hrManagement`, People and Attendance are ON, as already approved.
   - **Assets and My assets are OFF.** They stay off until your review.

## 1. Turn Assets and My assets on for testing (super admin)

1. Sign in as **super admin**. Open **Settings → Feature switches**. Only super admins see it.
2. Turn on **HR Management · Assets**, then **My assets**.
   - Expected: each switch saves on its own.
   - Expected: the audit log records `FEATURE_FLAG_CHANGED` with your name.
3. Reload. Expected:
   - The sidebar shows **HR Management** with **People · Attendance · Assets**.
   - The sidebar shows **My assets** under self-service.
   - **Inventory Management** has left the sidebar. It retires only when both the main switch and Assets are on.
4. Open the old Inventory address `/assets`. Expected: you are sent to **HR Management → Assets → Register**.
5. Open `/asset-forms`. Expected since #287: HR and admins are sent to the forms list (`/assets?tab=forms`, which with Assets on lands on HR Management → Assets); employees are sent to Tickets. A single form, `/asset-forms/<id>`, still opens for its employee and HR.

## 2. Super admin

| # | Click | Expected |
|---|---|---|
| 2.1 | HR Management → People | The People tab loads. Figures match the people list. Missing values show "—" or "Not recorded", never 0. |
| 2.2 | HR Management → Attendance, a past month | Figures equal the **monthly attendance report** for the same month and people, exactly. |
| 2.3 | HR Management → Assets → analytics | 8 KPIs. Missing data shows "—". Red appears only where an owner threshold is crossed: a missing item, or a repair out more than 14 days. |
| 2.4 | Assets → Register → **Add asset**, How many = 3, type with an ID prefix | "Added 3: XXX-n to XXX-n+2". Three rows with consecutive IDs. One "Created" entry in each item's story. |
| 2.5 | Add asset, How many = 3, the same serial twice in "Serial numbers" | Refused before anything is saved. Nothing is created. |
| 2.6 | Old pages: `/team`, `/analytics`, `/attendance/admin`, `/insights` | Each one redirects to the matching HR Management tab, or to HR Management. |

## 3. HR (HR flag, not an admin)

| # | Click | Expected |
|---|---|---|
| 3.1 | HR Management → Assets | The tab opens with company scope. |
| 3.2 | Register → an item → **Mark missing** with a note, then **Found** with a note | The item's story shows who, when and each note. Health rate counts it while it is missing. |
| 3.3 | Register → an item → **Retire** with reason "Sold" | It leaves the active register, and its history is kept. |
| 3.4 | Requests and movements → a **Return** request from the employee | Approve/Reject are available straight away: Return is HR only. |
| 3.5 | Requests → a **New item** request still waiting for the manager | Shows "Waiting for manager". Approve/Reject are locked with "Waiting for the manager (name) first". Waiting days are not red. |
| 3.6 | The same request after the manager approved | HR can now approve. Then **Mark ready**, then **Handed over**. The tracker moves through Ready to collect → Done. |
| 3.7 | Send an asset form to **two people at once** | Two forms with the same batch code. The forms list can filter by that batch. |
| 3.8 | Open any asset form you issued → print area → **Save your signature** (draw, save), then **Replace your saved signature** with **Upload an image** (PNG or JPG, up to 200 KB) | The new signature is live. The old one is kept as revoked, not deleted. A GIF or a file over 200 KB is refused before sending. |
| 3.9 | Open a form the employee signed → **Print** | A4 on the letterhead of the item's entity, showing the employee's signature. HR's saved signature appears if chosen. |
| 3.10 | Open a request with photos | Photos open only through Apex. The address is not public. |
| 3.11 | A form still waiting for the employee → **Mark as printed** | Status "Printed · waiting for signatures" (amber). No more "fill in your form" reminders. Marking it again changes nothing. |
| 3.12 | Upload the signed paper copy to that form → **Check the signed copy** → complete | Status goes "Signed copy uploaded" → Completed. If HR-picked assets are still held, completing is refused with a reason. |
| 3.13 | Print a form | One A4 page per form, no blank pages, the letterhead of the item's entity (items from two entities share one combined header), signatures shown. |

## 4. Manager

| # | Click | Expected |
|---|---|---|
| 4.1 | Notification "… needs your approval" after the employee raises **New item**; click it | It opens **My assets → Waiting for you**. |
| 4.2 | The sidebar's **My assets** item, then **Waiting for you** | The menu item shows the number waiting (blue, not red). The employee's request is listed. After you decide, the count drops; at zero no number shows, and the tab says "Nothing is waiting for your decision." |
| 4.3 | **Not approve** with a note | The request ends as "Not approved by manager". The employee is told and sees the note. HR never gets it. |
| 4.4 | A second request → **Approve** | The employee and HR are told. The tracker shows "Manager approved", with your name and the date. |
| 4.5 | Try to decide a request where you are not the manager (use another manager's request id) | Refused (403). |
| 4.6 | HR Management → Assets | Not shown. The Assets tab is company scope only, so managers decide from My assets. |

## 5. Employee

| # | Click | Expected |
|---|---|---|
| 5.1 | My assets → **What I have** | Your assigned items are listed. Missing details show "—". |
| 5.2 | Raise a request → **New item**, with Needed by = a past date | Refused: the date can't be in the past. |
| 5.3 | Raise **New item**, Needed by = next week | The tracker shows Submitted → Manager approval → HR → Ready to collect → Done. |
| 5.4 | Raise **Return** | The tracker has no manager step: HR only. |
| 5.5 | Raise **Repair or damage** on an item, describe the problem, add a photo | It goes to HR only. The photo shows on the request. |
| 5.6 | Raise **Lost or stolen** with last seen date and place | It goes to HR only. The details show on the ticket. |
| 5.7 | Raise **Give to a colleague** | Your manager approves first, then HR. The item moves to the colleague when it is handed over. |
| 5.8 | **Cancel** a request while it is still Submitted, with a reason | It is cancelled. HR (and the manager, if waiting) is told. |
| 5.9 | Open an asset form HR sent → sign with **Draw** → Submit | The form shows the signature method and date. HR sees the drawn signature. |
| 5.10 | Another form → **Download form**, sign on paper, **Upload signed form** (PDF) | The upload is listed. The form shows "Signed copy uploaded" until HR checks it. The same file again is refused as a duplicate. |
| 5.11 | Try to open another person's form address | Refused or not found. |

## 6. Allocation backfill (dry run, owner only)

In the staging backend Render Shell:

```
cd backend && npx ts-node --transpile-only scripts/asset-allocation-user-backfill-dry-run.ts
```

Expected: a table of **counts only**: total, already linked, would link (by employee id / one clear name), left (name fits several people / no account). It shows no names and writes nothing. Filling `userId` for real is a separate, approved step.

## 7. Roll back: switch off

If anything is wrong:

1. As **super admin**: **Settings → Feature switches**, turn off **My assets**, then **HR Management · Assets**.
2. Reload. Expected:
   - **Inventory Management** is back in the sidebar, and `/assets` opens it again with no redirect.
   - My assets and the Assets tab are gone. Their addresses and endpoints answer as if they did not exist.
   - People and Attendance are unchanged.
3. To roll back the whole of HR Management: turn off `analytics.hrManagement`. Expected: every retired page is back in the sidebar with no redirects. Their code was never deleted.
4. **Data:** nothing written while testing is lost when a switch goes off. That includes requests, forms, signatures, signed copies and photos. Signatures and signed copies are kept as long as the asset record.
