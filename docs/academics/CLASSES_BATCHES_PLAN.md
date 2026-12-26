# Classes, Batches & Teacher Allocation — plan

Agreed with the owner on 2026-12-23. Branch `feat/classes-batches`.

## Where things stand

| Page | Today | Stored in |
|---|---|---|
| Classes | **sample data**, never saves | nothing (page `SEED_CLASSES`) |
| Batches | saves | `batches/` (by class *name*) |
| Teacher Allocation | saves | `teacherAllocations/` (by class *name*) |
| Classroom Allocation | saves | `classrooms/`, `classroomAllocations/` |
| Student Allocation | **sample data** (15 made-up children) | nothing |

Lesson Plans, Assessments, Consent Forms and Timetable already read `classes/{id}`, which only
`seedEmulator.js` writes. Children carry a class **name** (`students.class`) and no batch.
Parent Chat finds a child's teachers by matching `teacherAllocations.classKey` to that name.
Timetable keys its documents by **class id** — ids must never change.

Routes, registry entries and role grants exist for all five pages; no new module is added.

## What v1 does

1. **Classes are real.** The Classes page lists and edits `classes/{id}`: code, name, age group,
   description, status. Names are unique per school, whatever the case. **Renaming cascades**
   to every child's `students.class` and to the `className`/`classKey` on batches, teacher
   allocations, classroom allocations and timetables, so nothing loses its link. A class with
   children, batches or allocations can be made Inactive but not deleted.
   Class names children carry with no class record are listed as "Not set up yet" with a
   one-click **Create**, so the list can start from the school's real data.
2. **Children go into a class and batch.** Student Allocation lists the school's real active
   children with their class and batch. Admins move one child or many: choose class, then
   optionally a batch of that class. Moving class clears a batch from another class. A batch
   cannot take more children than its capacity (server refuses; page warns first).
   Stored as `students.class` (unchanged, so every module keeps working) + `students.classId`
   + `students.batchId`. Each move writes an `classMoves/` record (child, from, to, reason, who,
   when) shown as the child's history on the page.
3. **Teachers go to a class, optionally one batch.** Teacher Allocation picks the class from the
   real list (no more free text), an optional batch of it, and a role: Lead or Assistant.
   Hours default from the batch. One allocation per teacher + class + batch. Existing
   allocations keep `classKey`, so Parent Chat and Timetable keep working; `classId` is added.
4. **Desktop edit, phone view.** Owner / admin / centre admin edit on desktop. Teachers get a
   **My classes** screen on staff mobile: their classes and batches with hours and room, and the
   children in each (name, photo; tap through to the child where they already have access).

Batch pages show real children in each batch instead of "size of the whole class".

## Out of v1

Promotion at year end, waitlists, automatic batch filling, substitute teachers, per-batch
timetables, parent-side display of batch. Fees by class/batch are not touched.

## Data

- `classes/{id}` — schoolId, centerId, code, name, nameKey, ageGroup, description,
  status ("Active" | "Inactive"), createdAt/By, updatedAt/By. Existing ids kept.
- `students/{id}` — adds `classId`, `batchId` (`""` = none). `class` stays the name.
- `teacherAllocations/{id}` — adds `classId`, `batchId`, `batchName`, `role` ("lead" | "assistant").
- `classMoves/{id}` — schoolId, studentId, studentName, from {classId, className, batchId,
  batchName}, to {…}, reason, movedBy, movedAt.
- Only `==` queries, so no composite index.

## Phases

0. **Read production** — done 2026-12-23 (school `ydseawoods`, read-only):
   0 `classes`, 0 `batches`, 0 `teacherAllocations`, 0 `classroomAllocations`, 0 `timetables`,
   0 `lessonPlans`. 21 active children: Daycare 16, Playgroup 3, Nursery 1, LKG 1; none has
   `classId` or a batch. So **no backfill script**: nothing stored needs migrating. After
   release the admin creates the four classes from "Not set up yet" (one click each), which
   also sets `classId` on those children. Until then Lesson Plans and Timetable have no classes
   to offer in production — this module unblocks them.
1. **Classes real** — `classService` (CRUD, rename cascade in batched writes, delete guard,
   "not set up yet" list); Classes page on the API; drop `academicsService` seed fallback.
   Found while building: production has 2 announcements and 1 holiday saved against the old
   picker ids ("1"–"5"), so a class created under one of those names (LKG/UKG = Junior/Senior
   KG) takes that id when free. Release step: create Daycare (→ 5), Playgroup (→ 1),
   Nursery (→ 2) and LKG (→ 3) from "Not set up yet".
2. **Student Allocation real** — list/move/bulk-move endpoints, capacity check, `classMoves`;
   page on the API; Batches page counts real children.
   Done 2026-12-23 (PR #240): page rebuilt as Student Enrollment on the shared allocation UI;
   batches with children cannot be deleted, re-classed or shrunk below them.
3. **Teacher Allocation** — class picker, batch, role, hour defaults (production has no
   allocations yet, so `classId` is filled on save; reads still fall back to `classKey`).
   Done 2026-12-23 (PR #240): class given by id or name (must exist on Classes), role stored as
   `classRole`; a batch named by an allocation cannot be deleted or re-classed.
4. **My classes on staff mobile.**
   Done 2026-12-23 (PR #240): `/my-classes` (Care card, first for teachers after Gate Register),
   `GET /api/academics/my-classes`. Rides the `academics-classes` page and `classes_batches.view`,
   which production teachers already hold, so no role grant is needed. Translated in all four
   staff languages. Matches the login by `accountId || userId`, so Google sign-in mirrors work.
5. Tests (emulator suite), `verify:all`, render check on desktop and phone, PR, deploy,
   backfill on production, MASTER_PLATFORM_STATUS + CHANGELOG.
   Done 2026-12-23: PR #240 merged (`fc4855f`), backend and frontend deployed. Production classes
   created with `classService.create` (actor `release:pr-240`): Daycare 5 (16 children), Playgroup 1
   (3), Nursery 2 (1), LKG 3 (1); 0 active children left without a class. No teacher allocations or
   batches exist in production yet, so My Classes is empty until an admin makes them.

## Coordination

Timetable (`feat/timetable`, not merged yet) reads `classes/{id}` and teacher allocations by
class name. This work keeps both shapes, so either can merge first; whichever merges second
rebases.
