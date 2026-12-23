# Module — Staff Checklists: implementation plan

**Status:** in build (branch `feat/staff-checklists`). **Date:** 2026-12-23.
Scope agreed with the owner on 2026-12-23. The out-of-scope list is part of the plan.

## What the school gets

Four kinds of checklist, all built the same way: a **checklist** (the template: title, items,
who does it, when it is due) produces **runs** (one filled-in copy for one period).

| Kind        | Repeats                         | A run is due                                  | Example                          |
|-------------|---------------------------------|-----------------------------------------------|----------------------------------|
| Daily duty  | chosen weekdays (Mon–Sat)       | that day at the due time                      | Opening checks, room ready, gate locked |
| Audit       | weekly (a weekday) or monthly (a day of month) | that day of the week / month, at the due time | Fire extinguisher, first-aid box, kitchen hygiene |
| Onboarding  | never; started per new hire     | the date chosen when it is started           | Documents collected, training, ID card |
| One-off     | never; one run                  | its due date and time                        | Annual day prep, inspection visit |

- **Items:** up to 40, each a short line of text; an item can be marked **photo required**.
- **Assignment:** to roles (all teachers, all reception…) and/or named staff logins, optionally
  for one class (shown on the list; it does not limit who sees it).
- **Who ticks:** *each person* (everyone assigned gets their own copy; default for onboarding is
  "anyone") or *anyone* (one shared copy; whoever does an item ticks it).
- **Ticking:** records who and when. A note (≤200 chars) and a photo (≤5 MB, JPG/PNG/WebP) are
  optional, the photo required where the item says so. An item can be unticked by the person who
  ticked it, or by a manager, until the run is closed by a manager.
- **Status of a run:** open → done (every item ticked). Done after the due time = **late**.
  Past due and not done = **missed** (the run stays tickable for 7 days, then is locked as missed).

## Follow-up

- **Desktop compliance** (managers): today's runs by checklist and by person (done, late, open,
  missed), a history range (≤92 days) with completion rate per checklist and per person, and any
  run opened to see each item's tick, note and photo.
- **Overdue push:** 15 minutes after a run's due time, if not done, the assignees get a bell alert
  and push; 60 minutes after, the managers (holders of `staff-checklists-manage`) get one alert
  listing what is still open. Once per run and stage (claimed in a transaction). Nothing is sent for
  runs more than 24 hours overdue (a server that was down does not ring about yesterday).
- **Report Center:** a "Staff checklists" section — completion by checklist and by person for a
  range, CSV export of both tables and of every run.

## Who sees what

Two permission modules, the Staff HR self/manage split:

| Module                     | routeKey                   | Grants                                             |
|----------------------------|----------------------------|----------------------------------------------------|
| `staff_checklists`         | `staff-checklists`         | My checklists: see and tick my runs                |
| `staff_checklists_manage`  | `staff-checklists-manage`  | build checklists, start onboarding, compliance, Report Center section; `delete` archives a checklist |

| Role                                 | self | manage                     |
|--------------------------------------|------|----------------------------|
| admin, center_owner, center_admin    | ✓    | view, create, edit, delete |
| teacher, accountant, reception       | ✓    | —                          |

Surfaces: staff mobile **My checklists** (tick, note, photo); desktop **Checklists** page with
My checklists / Today / Checklists / History tabs (managing tabs only for managers). Building
checklists is desktop only (phone gate on the editor); ticking works on both.

## Data

- `staffChecklists/{id}` — schoolId, title, kind, items [{ id, text, photoRequired }],
  schedule { days[], weekday, dayOfMonth, frequency, dueTime, dueDate }, assign { roles[],
  userIds[], classId, className }, completion ("each" | "anyone"), status (active | archived),
  createdAt/By, updatedAt/By/ByName.
- `staffChecklistRuns/{checklistId}__{period}__{userId|all}` — schoolId, checklistId, title, kind,
  period, dueDate, dueTime, dueAt (ISO), subject { userId, name } (onboarding), assigneeIds[],
  assigneeNames, classId/className, items [{ id, text, photoRequired, done, doneAt, doneBy,
  doneByName, note, photo { path, contentType, size } | null }], doneCount, total, status
  (open | done | missed), completedAt, late, createdAt.
- `staffChecklistReminders/{runId}__{overdue|escalated}` — claim docs.
- Photos: private storage `checklist-photos/{schoolId}/{runId}/{itemId}.{ext}` (privateFileStore),
  read only through the API by an assignee or a manager.
- Deterministic run ids, so the generator, a second server and a person opening the list at the
  same moment create one run. `==` queries only; no composite index. No rules change (API only).
  None of these names is an orphaned finance collection.

Runs are generated for today by the scheduler tick (every 5 minutes) and on demand whenever
someone opens their list or Today; a checklist created mid-day shows up at once. Assignees are
resolved when the run is created; later assignment changes affect new runs only.

## Build checklist

- Backend: `services/staffChecklistService.js`, `services/staffChecklistScheduler.js`,
  `routes/staffChecklistRoutes.js`, Report Center section, staff alert types, tests.
- RBAC: both modules in `roleService.SYSTEM_ROLES` + `MODULE_ROUTE_MAP` **and** `seedEmulator.js`;
  `grantStaffChecklistsRbac.js` for live role docs; frontend rbacConfig/permissions + baseline.
- Frontend: desktop page + tabs, route in App.jsx **plus** platform/registry entry (staffHr),
  sidebar, staff mobile screen, Report Center tab.
- Languages: staff-mobile strings and the two alert templates in Hindi, Marathi and Gujarati.
- No feature flag: every plan has it and the role grant decides who sees it. Demo seed for the emulator.

## Production steps after merge

- Deploy backend and frontend (production rebuild).
- `node scripts/grantStaffChecklistsRbac.js` (dry run), then `--confirm`, with
  `SCHOOL_ID=ydseawoods` inside `yd-backend`; copy the backup to /opt/yd/backups.

## Out of scope (v1)

- Scoring audits (pass/fail per item, scores), signatures, corrective-action workflow.
- Checklists for parents; per-child checklists.
- Editing a checklist's items changing runs already created.
- Offline ticking without signal.
