# Changelog

All notable changes to the KUE BOXS Care / Yellow Dot backend and platform are recorded here. This file starts retroactively at the Production Hardening security program (Milestone 2) — earlier history is available via `git log` and `docs/production-ops/00`–`08`, but wasn't reconstructed into changelog form to avoid inventing detail that wasn't contemporaneously recorded.

Format is loosely [Keep a Changelog](https://keepachangelog.com/); dates are `YYYY-MM-DD`.

**For current overall platform status, see `MASTER_PLATFORM_STATUS.md` at the repo root.** This file is the chronological record; that one is the point-in-time dashboard — keep both current when closing a milestone.

## [Unreleased]

### Security
- **Settings are per school, and no longer handed to everyone (2026-12-26).** `GET /api/settings` returned the whole `settings` collection (billing, `feeRules_*`, `tallyExport_*`) to any signed-in user, parents included, and `PUT /api/settings/:section` let an admin write any document in it. Sections are now stored as `settings/{section}_{schoolId}`, limited to school, academic, attendance, branding, notifications and parent; other names get 400 `UNKNOWN_SECTION`. People who can open Settings get their own school's sections; everyone else gets the school's name and logo. Letterheads and Reel Maker read the school they are for. The old unscoped documents are a read-only fallback for the deployment's own school (`SCHOOL_ID`), so no migration is needed. `firestore.rules` now denies direct client access to `settings`; **production needs** `firebase deploy --only firestore:rules`.

### Changed
- **Reel Maker takes photo consent from the admission form (2026-12-23).** Schools collect photo consent on the admission form, which the app does not hold, so Reel Maker's ideas, `GET /api/reels/media` and the Monday reminder no longer require a digital photo consent form. Every child counts as consented unless their parent said no in the app (declined the school's newest photo consent form, or answered no to its social media / website question); photos with such a child, staff-only entries and untagged photos are still held back. The Monday reminder now finds schools through their active staff instead of through consent forms.

### Added
- **Staff Hiring and Training (2026-12-25).** Two new pages under Staff. **Hiring** (`/staff/hiring`, module `staff_hiring`, owners and admins, desktop only): openings with a public apply page at `/jobs/:openingId` (no login, CV upload, closes itself on the last date), applicants by stage, interviews with results, notes and calls; Hire opens Add Employee filled in, marks the application hired on save and offers the onboarding checklist. **Training** (`/staff/training`, modules `staff_training` for everyone's own training and `staff_training_manage` for owners and admins): trainings with who must have them and how long they last, records with private certificates, who is missing what (with a CSV), sessions with attendance, and short courses with a quiz that writes the record when passed. Staff use it on the phone in English, Hindi, Marathi and Gujarati and can send in a certificate for the office to confirm. Alerts for applications, interviews, expiry, sessions, and a Monday summary (`services/staffDevelopmentReminders.js`). **Production needs** `scripts/grantStaffDevelopmentRbac.js` (dry run by default, `--confirm` to write). Plan: `docs/staff-hiring-training/`.
- **Weekly reel-ideas reminder (2026-12-23).** Every Monday from 10:00 to 18:00 school time, each school with a published photo consent form is checked for a fresh Reel Maker idea: an event or festival from the last 7 days (newest first), else at least 3 of this week's consented photos. If there is one, everyone who can open Reel Maker gets a bell item and a phone push (new staff alert type `reel_ideas`, in English, Hindi, Marathi and Gujarati) that opens `/reel-maker`. Skipped when the school made a reel in the last 3 days; at most once a week per school (`reelIdeaReminders/{schoolId}__{monday}`, claimed in a transaction); a server down on Monday sends when it is back, until 18:00, never later in the week. New `services/reelIdeaReminders.js`, started from server.js. No new permission or role grant.
- **Reel Maker: ideas, slide editing, camera and admissions card (2026-12-23).** No new permission or role grant. **Ideas for you** on the Make tab turns Child Journey photos and videos into ready-made reels (this week, this month, each event in the last 45 days, each festival holiday) with title, description and a matching look; one tap brings the files in. A file is offered only when every child tagged in it has a parent who agreed to the school's newest published photo consent form AND said yes to its social media/website question; staff-only entries never; with no such form the card asks the school to send one. Coming festivals and events are named so staff take photos on the day. New `GET /api/reels/suggestions` and `GET /api/reels/media?url=` (streams one Child Journey file for the canvas, same consent rule, school-scoped, create permission). Tap any slide to set a **caption**, an emoji **sticker**, a **filter** (Warm, Bright, Cool, Vintage, Black & white; blend modes, so Safari renders them too), **how it comes in** (fade, pop, zoom, wipe, slide or the look's own) and, for a video, **which part plays** (trim, 15 s at most). **Record a clip** opens the camera with the filter and caption shown live; clips go straight into the reel. Four **occasion looks**: Diwali (diyas), Christmas (snow), Admissions open, Graduation (stars). Optional **admissions closing card**: headline, phone and a QR code to a WhatsApp chat or a website (details remembered on the device), and a switchable “Made with KUE BOXS Care” line. **Share** opens the phone's share sheet (WhatsApp, Instagram) where the device supports sharing files, in the maker and the library. No automatic captions (that would need a paid service).
- **Tally export in Report Center (2026-12-23, PR #258).** New Report Center tab **Tally export** for owners and admins (needs the Expense & Profit page, Billing in the plan and `report_center.export`; no new permission or role grant). For any period up to 366 days, with presets for this and last financial year, it turns fee invoices (Sales, with discounts, late fee and CGST/SGST apart), credit notes (Credit Note), fee receipts (Receipt), approved expenses and paid refunds (Payment) and processed/locked payroll (Journal on the month's last day) into vouchers that balance to the paisa. Downloads: ledger masters XML, vouchers XML for Tally's Import, and a day-book CSV. Ledger names, Tally company name and per-child vs single receivable ledger are editable per school (`settings/tallyExport_{schoolId}`). New `GET /api/report-center/tally`, `/tally/xml`, `/tally/masters`, `GET|PUT /tally/settings`; CSV through the existing `/:section/export`.
- **Reel Maker (2026-12-23).** New module `reels` at `/reel-maker` (Communications; admin and center_owner view+create+edit+delete, center_admin without delete; also a Care card for owners/admins on the phone). An owner picks up to 30 photos and videos, writes a title and a short description, chooses one of four looks (Playful, Elegant, Festive, Minimal) and music, and the browser renders a 9:16 reel (1080×1920 on a computer, 720×1280 on a phone) with canvas + MediaRecorder: an opening card with title and description, each photo with slow movement (landscape photos framed over a soft backdrop), video clips up to 15 s each with their own sound (music ducks under them), transitions per look, the school logo in a corner, and a closing card with logo and school name; 90 s at most. MP4 where the browser can record it (Chrome/Edge 126+, Safari), WebM otherwise. Four built-in tracks are composed in code and synthesised in the browser, so there is nothing to license; owners can also use their own song. Source files never leave the device. Finished reels are saved to a private library (`reels` collection, files in privateFileStore under `reels/{schoolId}/`, served only through `/api/reels/*`) to watch, download, rename and delete; nothing reaches parents. Frames are driven by a Worker timer and the recording pauses while the tab is hidden, so a covered window does not record stills. New `GET /api/reels/logo` fetches the school logo server-side so the canvas stays recordable. `scripts/grantReelsRbac.js` grants existing role docs.
- **Multi-branch Dashboard (2026-12-23, PR #253; console screen PR #255).** New module `multi_branch` at `/multi-branch` (Overview, desktop only, `center_owner` view+export). Compares every centre an owner runs for a month, side by side with an "All centres" column: children and occupancy, attendance, fees, profit (fee income − approved expenses − payroll), admissions, staff present, checklists and open incidents, each from the module that owns it; CSV export. Each centre is its own school; new `centreGroups` collection links schools to owner emails, managed only by developer / super_admin via `/api/centre-groups` and the new platform console page `/platform/centre-groups`. A group applies only when it lists the caller's email and their current school. One section failing for one centre blanks only that section. `grantMultiBranchRbac.js` for live role docs (run on `ydseawoods`).
- **Child Journey photos & videos (2026-12-23).** Staff can now add photos and videos to children's journeys from `/child-journey/media` (desktop button and the staff phone app; on a phone the picker offers the camera). One upload takes up to 10 files and any number of ticked children (search, or "All of <class>"); each child gets one entry per file and their parents one notification for the upload. Videos are one minute at most (checked on the phone, and again by the API) and get a poster frame; photos are shrunk to 1920 px before upload. New endpoint `POST /api/journey/media` (staff only) accepts only `journey/media/` Storage URLs. A video entry with no poster now stores an empty thumbnail instead of its own video URL. No new permission: it uses the existing Child Journey access; storage rules unchanged.
- **Store order notifications (2026-12-23, PR #250).** When a parent places a school store order, everyone who can open the Inventory page (owners, admins, centre admins) gets a staff bell alert, also pushed to their phones (`store_order_placed`, on the always-push list). It names the child, the parent, up to three items and the total, says payment is at the office, and opens `/inventory?tab=orders`. Templates `staffStoreOrderPlaced` in English, Hindi, Marathi and Gujarati. Sent after the order is saved, so a failed alert never affects the order; a refused order sends nothing. Shopping-bag icon in the bell.
- **Inventory & School Store (2026-12-23, PR #246).** New module `inventory` at `/inventory` (Daily Ops, desktop only; admin and center_owner full, center_admin without delete). **Stock:** items with unit, location and reorder level, flagged low or out of stock; quantity changes only through Stock in (supplier, unit cost), Stock out (reason) or a stock count (note), each written to `stockMovements`, never below zero. **Assets:** register in `assets` with unique tag, quantity, location, condition, purchase and warranty. **School store:** parents order for a linked child from Daily Care → School Store (`/api/parent/store/*`) and pay at the office; open `storeOrders` hold their stock, the office marks them paid (cash/UPI/card/bank) and handed over, and hand-over deducts stock in one transaction or is refused if short. Parents cancel their own unpaid orders; the office cancels with a reason. No online payment and no link to Billing or Expense & Profit. CSV downloads for stock, history and assets. `scripts/grantInventoryRbac.js` grants existing role docs (run in production for `ydseawoods`).
- **Classes saved for real (Academics, 2026-12-23).** The Classes page was sample data; it now reads and writes `classes/{id}`, the list Lesson Plans, Assessments, Consent Forms, Timetable and every class picker already read (only the emulator seed wrote it before, so production had none). Creating a class links the children carrying its name (`students.classId`, which parent-side notices, holidays and events match on); a rename reaches children, batches, teacher and room allocations, timetables and consent forms; a class anything points at cannot be deleted. Class names children carry with no class are offered under "Not set up yet". A class named like one of the old picker fallbacks (Playgroup "1" … Handwriting "7", LKG/UKG as Junior/Senior KG) takes that id when free, because production announcements and holidays were saved against them. The seed fallbacks in `academicsService` (backend, removed) and the frontend picker client are gone. Plan: `docs/academics/CLASSES_BATCHES_PLAN.md`.
- **Student Enrollment saved for real (Academics, 2026-12-23).** The page at `/academics/student-allocation` was 15 made-up children; it now lists the school's active children with their class and batch, and the centre's leaders move one child or many into a class and, optionally, one of its batches (`students.batchId`). A move that would overfill a batch is refused whole; every move is recorded in `classMoves/` (from, to, reason, who) and shown as the child's history. Batches now count the children actually in each batch, and a batch with children cannot be deleted, moved to another class, or shrunk below them.
- **My Classes on the staff phone app (Academics, 2026-12-23).** A Care card that shows a teacher their classes and batches from Teacher Allocation, each with role, hours, room and the children in it (tap a child for their profile). Read-only, in English, Hindi, Marathi and Gujarati. Uses the Classes page permission teachers already hold. `GET /api/academics/my-classes`.
- **Teacher Allocation by class and batch, with roles (Academics, 2026-12-23).** The class is now picked from Classes (stored as `classId`, keeping `className`/`classKey` so Parent Chat and Timetable still find a child's teachers); a teacher takes the whole class or one of its batches (`batchId`), as its Lead or an Assistant (`classRole`). Hours left blank take the batch's hours. One allocation per teacher, class and batch. A batch named by a teacher allocation cannot be deleted or moved to another class.

### Changed
- **Roles & Permissions — access switch and pending-change treatment.** Each module row now leads with a switch bound to its `view` permission, the control the dependency rules already treat as the module's master; the remaining verbs stay checkbox-style chips, now ticked when granted and tinted by their own risk. Unsaved edits are named rather than merely announced: a changed row carries an accent and a `CHANGED` pill, each category header counts its changed modules, the save bar counts the changed permissions, and the role rail marks the role being edited `Unsaved`.
- **`components/ui/Switch.jsx`** — the switch that lived as CSS-only markup behind a local `Toggle` in `Settings.jsx` is now a shared component, with a focus ring and a reduced-motion rule. `Settings.jsx` keeps its call sites unchanged.

### Changed
- **Phase 2.6 — Roles & Permissions UI transformation (2026-12-09).** `src/pages/RolesPermissions.jsx` (2,270 lines, its own warm-ivory palette, no dark mode, six hand-rolled overlays) replaced by the folder module `src/pages/RolesPermissions/` built on PageShell/PageHeader/KpiRow, the canonical components, and tokens only — so the page matches the rest of the staff app and supports dark mode. The role dropdown became a persistent left rail; `window.confirm` became a real confirm dialog; the floating save island became a sticky save bar. No business logic, API contract, permission or backend behaviour changed. Lint errors fell 258 → 242; backend suite 684/684. Record: `docs/roles-permissions-redesign/PHASE2_ROLES_PERMISSIONS.md`.
- **Fixed (app-wide):** `styles/mobile.css` reset the padding that `.yd-input-has-left` / `.yd-input-has-right` rely on, so every `Input` with an icon drew it on top of its own placeholder at mobile widths.

### Known issue
- `.btn-primary` colours its label with `--yd-black`, which the `.dark` token block flips to `#FFFFFF` while the yellow fill stays `#F4C400` — every primary button is white-on-yellow in dark mode. One-line fix in `styles/components.css`, deliberately left for a design-system pass since it touches every page.

### Security
- Security Hardening Phase Completion Report produced after M16: all 10 Critical findings and all 5 tenant-isolation-shaped High findings across the whole program (M2–M16) are now closed. 9 infrastructure/hardening-shaped Highs from the original 2026-07-13 audit remain open and out of this program's scope. See `docs/production-ops/31_SECURITY_HARDENING_PHASE_COMPLETION_REPORT.md`, `29_SECURITY_COVERAGE_MATRIX.md`, `30_PRODUCTION_READINESS_REPORT_V2.md`.

## [M16] — 2026-07-14

### Security
- **Fixed**: `communicationRoutes.js` — holidays/notices/announcements update/delete had no `schoolId` check (any staff with write/delete permission could edit or delete another school's public content). Added `getHoliday`/`getNotice`/`getAnnouncement` getters and wired `checkTenantAccess` into all six mutation routes.
- **Fixed**: `updateHoliday`/`updateNotice`/`updateAnnouncement` spread the raw request body directly into the Firestore update, including any client-supplied `schoolId` — a legitimate same-school writer could reassign a record into a different tenant's namespace. Added `_stripImmutable()` to drop `schoolId`/`id` from every update body.
- Commit: `b5220ef`. Full report: `docs/production-ops/28_MILESTONE_16_COMMUNICATION_MODULE_HARDENING.md`.

## [M15] — 2026-07-14

### Security
- **Fixed**: `attendanceRoutes.js`'s `checkOut()` (falsifiable check-out time for a foreign school's student) and `generateStudentQR()` (valid check-in QR generated for any studentId, no tenant check).
- **Fixed**: `staffAttendanceRoutes.js` — `staffMonth`, attendance record update/remove, and shift update/remove all lacked tenant checks.
- **Fixed**: `qrRoutes.js` — center-QR read/regenerate had no tenant check; `qrConfigs` carries no `schoolId` of its own, so added a bespoke `qrService.centerBelongsToSchool()` check instead of the generic helper.
- Commit: `88ba04e`. Full report: `docs/production-ops/27_MILESTONE_15_ATTENDANCE_PLATFORM_HARDENING.md`.

## [M14] — 2026-07-14

### Security
- **Fixed**: `ptmService.rescheduleBooking()`/`cancelBooking()` accepted a `parentId` argument and never checked it — any authenticated parent, any school, could reschedule or cancel any other parent's PTM booking by ID. Lowest attacker-privilege-bar finding across the whole program (parent role, not staff/admin).
- **Fixed**: `POST /api/parent/ptm/:id/book` now tenant-checks the target PTM; `GET /api/parent/ptm` no longer trusts a client-supplied `studentId` and uses the parent's real `schoolId` instead of a hardcoded fallback.
- **Fixed (follow-up, same day)**: `req.parent.parentId` doesn't exist — the parent-profile object only carries `.uid`. Every PTM call site had silently been passing `undefined` as the ownership key, defeating the fix above until caught by this milestone's own live verification. Switched to `parent.uid` everywhere.
- **Fixed**: missing `ptmBookings` (ptmId+studentId+status) composite index, found blocking `GET /api/parent/ptm` for every parent in production — pre-existing, unrelated to the ownership fix, same class of gap as the M8 PTM index issue.
- Commits: `e626c83`, `ab0f588`, `7821dd0`. Full report: `docs/production-ops/26_MILESTONE_14_PTM_BOOKING_OWNERSHIP.md`.

## [M13] — 2026-07-14

### Security
- **Fixed**: `staffRoutes.js` — every by-ID endpoint (`GET/PUT/DELETE/:staffId`, `restore`, `invite`, `link-user`, `unlink-user`, `disable-user`) lacked a tenant check, exposing cross-tenant staff PII and allowing role escalation via the mutable `role` field and Auth-account lockout via `disable-user`.
- **Fixed**: `staffController.invite()`'s `_ensureAuthUser()` writes a real `users/{uid}` Firestore document directly — a second, parallel account-creation path entirely separate from `userService.js`, which used `staff.role` with no validation at all. Now routes through `userService`'s `_resolveAssignableRole()`, closing the same class of bypass-role escalation M12 closed for `userRoutes.js`.
- Commit: `f75a26c`. Full report: `docs/production-ops/25_MILESTONE_13_STAFF_MANAGEMENT_TENANT_ISOLATION.md`.

## [M12] — 2026-07-14

### Security
- **Fixed**: systemic cross-tenant IDOR (H1) across `payrollController.js`, `leaveController.js`, `performanceController.js`, `familyRoutes.js`, `departmentController.js`, `designationController.js`, `roleRoutes.js`, `userRoutes.js` — every by-ID fetch/update/delete now verifies the record's `schoolId` matches the caller's before proceeding, reusing `checkTenantAccess` from Milestone 8.
- **Fixed**: role-escalation path in `userService.js` — a client-supplied `role` of `developer`/`super_admin` could previously be granted to any user, any tenant, through the ordinary user-management API. Now capped via `ASSIGNABLE_ROLES`/`_resolveAssignableRole()`.
- **Fixed (stopgap)**: cross-tenant mutation of shared `roles/{admin|teacher|...}` system-role documents via `roleRoutes.js`. The underlying shared-document data model (fixed slug, first-writer-wins seeding) is unchanged — tracked as accepted debt pending a dedicated migration.
- **Added**: `permissionAuditLogs` composite Firestore index (`roleId`+`schoolId`+`timestamp`) so audit-log reads are scoped server-side, not just pre-checked.
- **Added**: `SECURITY_ARCHITECTURE.md` as the canonical authorization/tenant-isolation reference (introduced just before M12, extended by it).
- Commit: `d958c93`. Full report: `docs/production-ops/23_MILESTONE_12_HR_FINANCE_ADMIN_TENANT_ISOLATION.md`.

## [M11] — CCTV credential protection (Critical C8)
- **Fixed**: `mask()` now scrubs `password` and every embedded-credential URL field (`streamUrl`, `mainStreamUrl`, `liveStreamUrl`, and the snake_case `stream_url` alias — the last one missed in the first pass and caught by the milestone's own production verification).
- **Added**: `extractUrlCredentials()` — a custom RTSP `streamUrl` with embedded `user:pass@` is parsed server-side at create/update time so the stored URL is always credential-free.
- Commits: `cc11fb3`, `3d6738a`.

## [M10] — Pickup authorization & CCTV configuration tenant isolation (Critical C7)
- **Fixed**: `pickupAuthorizationController.js` update/delete and `cctvController.js` update/delete/test/verify now tenant-check before mutating.
- **Fixed**: `cctvAccessResolver.js`'s `canViewCamera`/`canParentViewCamera` — bypass roles (`developer`/`super_admin`) previously had no tenant restriction at all; the school check now runs before any role branch.
- Commit: `cc3285f`.

## [M9] — Child Journey authorization & ownership (Critical C6)
- **Fixed**: `journeyRoutes.js` staff routes gated `staffOnly`; parent route (`GET /api/parent/journey`) now ignores any client-supplied `childId` in favor of the server-resolved linked child.
- Commit: `aa2e5f0`.

## [M8] — Events & PTM authorization and tenant isolation (Critical C5)
- **Fixed**: `eventRoutes.js`/`ptmRoutes.js` — added missing `staffOnly`/`blockUnknown` gates and wired `checkTenantAccess` (new, reusable) into by-ID mutation routes.
- **Added**: `middleware/tenantRecordAccess.js` — the generic `checkTenantAccess(req, record)` helper reused by every milestone since.
- Commit: `42a7551`.

## [M7] — Incident reports authorization and tenant isolation
- **Fixed**: `incidentRoutes.js` — staff-only gating plus tenant isolation on by-ID routes.
- Commit: `ffcfd75`.

## [M6] — Student CRUD tenant isolation (Critical C3)
- **Fixed**: student `GET`/`PUT`/`DELETE` (inline in `server.js`) now tenant-check before returning/mutating.
- **Accepted debt**: student IDs remain globally sequential, not namespaced per school — tenant checks make ID-guessing irrelevant to authorization, so this was deliberately not changed.
- Commit: `0de95e2`.

## [M5] — Student medical records & private notes access control
- **Fixed**: `students/{id}/medical` and `students/{id}/notes` subcollection routes — ownership (parent-own-child) + tenant checks; notes remain staff-only, zero parent visibility by design.
- Commit: `1bbea9d`.

## [M4] — `sync-user` role self-assignment (Critical C1)
- **Fixed**: `POST /api/auth/sync-user` could previously let any signed-up user grant themselves an arbitrary role (including `super_admin`) via the request body. `req.user` is now built entirely from server-verified data; the route never reads `role`/`permissions`/`schoolId`/`tenantId`/`center` from the request body.
- Commit: `6a7cb29`.

## [M3] — Billing / invoice data leak
- **Fixed**: `scopeFinanceQuery`/`checkInvoiceOwnership` (new, `middleware/requestScope.js`) — parents can no longer request another family's invoice by supplying a different `studentId`/invoice number; the server always overrides with the caller's own linked child.
- Commit: `0ccd606`.

## [M2] — Pickup-authorization IDOR
- **Fixed**: pickup-approve/reject routes now check ownership/tenant before acting.
- Commit: `b2378ab`.

---

*Retroactive entries above were reconstructed from `git log` and the corresponding dated reports in `docs/production-ops/`; treat commit hashes as authoritative over any prose summary here if they ever disagree.*
