# Module 37 — Admissions & Enquiries: implementation plan

**Status:** plan, not built. **Plan tier:** Pro (`minPlan: "professional"`). **Date:** 2026-12-22.
Out of scope (module 38): public online admission form, waitlist. Out of scope (finance): fees at admission.

## What staff get

- **Enquiries list** — search, filter by stage / source / assigned staff / follow-up due.
- **Pipeline board** — kanban by stage; drag a card to move it (writes a stage-change entry).
- **Enquiry page** — child (name, DOB, class sought, preferred start), parent (name, phone, email),
  source, assigned staff, next follow-up date, notes and activity timeline (calls, tours, stage changes).
- **Follow-ups** — "Due today" and "Overdue" tabs; daily app alert to the assigned staff member.
- **Funnel numbers** — enquiries this month, conversion rate, by source, reasons lost, stage counts.
- **Admit** — opens the existing Add Student wizard (`/students/new?fromEnquiry=<id>`) prefilled;
  on save the enquiry is linked to the new student and moved to Admitted.
- **Visitor log link** — signing in a `prospective_parent` visitor offers to attach the visit to a
  matching enquiry (phone match) or create one; that marks the enquiry Toured.

## Stages

`new → contacted → tour_booked → toured → form_given → admitted`, plus `lost` (needs a reason:
fees, distance, timing, chose another school, no response, other). Fixed list in v1.

Sources: walk-in, phone call, WhatsApp, website, referral, social media, event, other.

## Data (Firestore)

- `enquiries/{id}` — `schoolId`, `centerId`, child/parent fields above, `stage`, `source`,
  `assignedTo`, `nextFollowUpAt`, `lostReason`, `studentId` (once admitted), `visitorIds[]`,
  `createdBy`, timestamps. The seed already writes an early shape of this collection; the seeder
  will be updated to the new shape. Not one of the orphaned finance collection names.
- `enquiries/{id}/activity/{id}` — type (`note | call | tour | stage_change | admitted`), text, by, at.
- Firestore rules: deny client access (backend-only via Admin SDK, as other modules).

## Backend (`yellowdot-backend`)

- `services/enquiryService.js` — CRUD, stage transitions with validation, activity log,
  follow-up queries, funnel aggregation, link-student, link-visitor.
- `routes/enquiryRoutes.js` — `/api/enquiries` guarded by `admissions.{view,create,edit,approve}`
  (`approve` = Admit / mark Lost); feature gate `ADMISSIONS` in `platform/features/catalog.js`
  + `planAccess.js`.
- Daily follow-up alert job + new notification type in `notificationService.js`.
- Role grants: `admissions` already exists in `roleService.SYSTEM_ROLES` (owner, principal, admin);
  change `MODULE_ROUTE_MAP.admissions` to `["admissions", "students"]`; add to `seedEmulator.js` role map.
- `scripts/grantAdmissionsRbac.js` — live role docs drift from SYSTEM_ROLES, so grant on prod
  (backups copied out of the container to `/opt/yd/backups`).
- Visitor service: optional `enquiryId` on prospective-parent sign-in.
- Tests: `test/enquiries.test.js` (stages, permissions, funnel, admit link, tenant isolation).

## Frontend (`yellowdot-frontend`)

- `pages/admissions/` — Enquiries (list / board / follow-ups / numbers tabs), EnquiryDrawer, form.
- `App.jsx` route `/admissions` + entry in `platform/registry` (people module group) — else CI
  `verify:all` fails. Quick-navigation Admissions tile gains "Enquiries".
- StudentWizard reads `fromEnquiry`, prefills, and calls link-student after save.
- Visitors sign-in: enquiry match prompt for prospective parents.
- `permissions-baseline.json` updated.
- Languages: staff desktop stays English (per the languages decision); staff phone screen is v2.

## Delivery

One branch `feat/admissions-enquiries`, one PR. Verified on the local emulator stack (UI checked in
the browser pane, not by grep), backend suite green with the four emulator env vars.
