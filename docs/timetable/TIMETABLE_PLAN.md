# Module — Timetable: implementation plan

**Status:** built, not yet committed (branch `feat/timetable`). **Plan tier:** Starter. **Date:** 2026-12-23.
**Roadmap line:** "Teachers and parents see each day's schedule." Feature flag `TIMETABLE` already
exists in the catalog, featureFlags.js and releaseService (stage internal / development).

Scope agreed with the owner on 2026-12-23. The out-of-scope list is part of the plan.

## What the school gets

- **Weekly timetable per class** — one repeating Monday–Saturday schedule for each class in
  `classes` (Playgroup, Nursery…). Each slot: start, end ("HH:mm"), title (Circle time, Snack,
  Free play…), kind (activity, meal, nap, play, routine, other), optional learning area (the
  Lesson Plans list), optional note. Slots in one day may not overlap; at most 20 per day.
- **Day changes** — a one-off change for a date: either *closed* (holiday) or a replacement list
  of slots for that day, with a short reason ("Sports day"). A change is for one class or for the
  whole school; a class change wins over a whole-school one on the same date.
- **Lesson plan items** — next to a slot that has a learning area, show that day's activities in
  the same area from the class's week plan. Read-only; never writes to Lesson Plans. Parents see
  them only when that week plan is shared (same rule as the Lesson Plans parent view).

## Who sees what

| Who                                    | Where           | What                                                   |
|----------------------------------------|-----------------|--------------------------------------------------------|
| admin, center_owner, center_admin       | desktop page    | build and change every class's week and day changes   |
| teacher                                | staff mobile    | today and the week; their allocated classes first, others selectable |
| parent                                 | parent mobile   | today and the week for each child's class              |

Desktop editing only; the edit page asks for a computer on a phone (Report Center recipe).

Permission module `timetable`: `view, create, edit, delete`.

| Role          | view | create | edit | delete |
|---------------|------|--------|------|--------|
| admin         | ✓    | ✓      | ✓    | ✓      |
| center_owner  | ✓    | ✓      | ✓    | ✓      |
| center_admin  | ✓    | ✓      | ✓    | ✓      |
| teacher       | ✓ (own classes) | — | — | —    |

Parents are served by parent endpoints, not this permission, and resolve children with the same
defensive `studentId` lookup as `/api/parent/me` (memory: parent endpoints need the field).

## Data

- `timetables/{schoolId}__{classId}` — schoolId, classId, className,
  days: { mon..sat: [{ id, start, end, title, kind, learningArea, note }] },
  updatedAt/By/ByName.
- `timetableChanges/{schoolId}__{classId|all}__{YYYY-MM-DD}` — schoolId, classId ("" = whole
  school), date, closed (bool), reason, slots (as above, empty when closed), updatedAt/By/ByName.
- Deterministic ids, so two people saving at once write one document. Only `==` queries; no
  composite index. No rules change: Firestore denies by default and all access goes through the
  API. Neither name is one of the orphaned finance collections.

## Build checklist

- Backend: `services/timetableService.js`, `routes/timetableRoutes.js`, parent and staff read
  endpoints, school-scoped lookups (another school's id is a 404), tests.
- RBAC: `timetable` in `roleService.SYSTEM_ROLES` **and** `seedEmulator.js`, `MODULE_ROUTE_MAP`,
  `grantTimetableRbac.js` for live role docs (backup to /opt/yd/backups), permissions baseline.
- Frontend: desktop page (week grid per class + day changes), route in App.jsx **plus**
  platform/registry entry (Academics group), sidebar + Control Center card, staff mobile
  "Today's schedule", parent mobile schedule card/page, phone gate on the edit page.
- Languages: new staff- and parent-mobile strings in Hindi, Marathi and Gujarati.
- `TIMETABLE` flag on (catalog ga, every plan; frontend production group; release 1.0.0 testing); demo seed for the emulator.

## Production steps after merge

- Deploy backend and frontend (production rebuild).
- `node scripts/grantTimetableRbac.js` (dry run), then `--confirm`, with `SCHOOL_ID=ydseawoods` inside `yd-backend`; copy the backup out of the container to /opt/yd/backups.

## Out of scope (v1)

- Batch timetables (wait for real Student Enrollment).
- Automatic schedule generation, teacher/room clash solving, substitutions.
- Push notifications about schedule changes.
- Editing on phones; per-child schedules.
