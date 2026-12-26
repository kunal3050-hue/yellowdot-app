# Module — Staff Hiring & Training: implementation plan

**Status:** in build (branch `feat/staff-hiring-training`). **Date:** 2026-12-24.
Scope agreed with the owner on 2026-12-24. The out-of-scope list is part of the plan.

## Hiring (desktop, owners and admins)

- **Openings:** title, designation, job type, how many, place, description, what we look for, pay (text,
  optional), last date to apply. Status draft → open → closed (and back).
- **Public apply page** `/jobs/:openingId`, no sign-in: shows the opening and takes name, phone, email,
  town, qualification, years of experience, expected pay, when they can start, a message and a CV
  (PDF, Word, JPG or PNG, up to 3 MB). It answers only while the opening is open, the last date has not
  passed, the school is active and its package includes the module. The link can be turned off per opening.
- **Applicants:** from the link or typed in by the office. Stages New → Shortlisted → Interview → Offered →
  Hired / Not selected (with a reason). Board and list, notes, calls, CV, and the other openings the same
  phone number applied for.
- **Interviews:** date, time, how (in person, phone, video, demo class), place, interviewer. The
  interviewer gets an alert when it is set and on the morning. The result and feedback are recorded after.
- **Hired:** opens Add Employee prefilled. Saving it links the new employee and moves the applicant to
  Hired; the page then offers the onboarding checklist (Staff Checklists).
- **Deleting an applicant** erases the details, history and CV for good (privacy requests).

## Training

- **Trainings:** name, notes, how many months it stays valid (0 = never expires), who must have it
  (everyone, roles, designations), certificate needed or not. Optional **course** inside it.
- **Records:** employee, training, date, provider, expiry (worked out, editable), certificate file
  (PDF/JPG/PNG ≤ 5 MB). Added by the office, by a session, by passing a course, or sent in by the employee
  from the phone. A sent-in record counts only once the office confirms it.
- **Who is missing what:** per employee and required training: valid, expiring (30 days), expired, waiting
  to be checked, missing. CSV download.
- **Sessions:** date, time, place, trainer, invited staff. Marking who came writes their records; correcting
  the attendance corrects the records.
- **Courses:** up to 20 lessons (text, a video link, a file ≤ 10 MB) and up to 20 multiple-choice questions
  with a pass mark. Answers are marked on the server and never sent to the browser. Passing writes a record.
- **Reminders** (once each, 9:00–18:00): expiring in 30 days, in 7 days, expired → the employee; session
  tomorrow → invited staff; interview today → interviewer; Mondays a summary → training managers.

## Who sees what

| Module                  | routeKey                | Grants                                                        |
|-------------------------|-------------------------|---------------------------------------------------------------|
| `staff_hiring`          | `staff-hiring`          | openings and applicants; `approve` = hire / not selected; `delete` = erase an applicant |
| `staff_training`        | `staff-training`        | my training, my certificates, courses                          |
| `staff_training_manage` | `staff-training-manage` | trainings, records, sessions, courses, who is missing what     |

admin, center_owner and center_admin hold all three; teacher, accountant and reception hold
`staff_training` only. Plan feature `STAFF_DEVELOPMENT` (Thrive and up).

Surfaces: `/staff/hiring` desktop only; `/staff/training` desktop, and a phone screen for my training.

## Data

`jobOpenings`, `jobApplicants`, `jobApplicantActivity`, `trainings`, `trainingRecords`,
`trainingSessions`, `staffDevelopmentReminders` (claim docs). People are keyed by
`staff/{staffId}`, not by login, because helpers and drivers without a login need first-aid records too.
Files are private (`privateFileStore`): `job-cvs/…`, `training-certificates/…`, `training-lessons/…`.
API only: no rules change, `==` queries only, no composite index.

## Abuse limits on the public page

8 applications per address per hour and 100 per opening per day; a hidden field for bots; the file type is
read from its bytes, not its name; CVs are only ever downloaded, never opened inline; applicants never see
whether they have applied before.

## Production steps after merge

- Deploy backend and frontend (production rebuild).
- `node scripts/grantStaffDevelopmentRbac.js` (dry run), then `--confirm`, with `SCHOOL_ID=ydseawoods`
  inside `yd-backend`; copy the backup to /opt/yd/backups.

## Out of scope (v1)

- Posting to job sites, offer letters, applicant emails or SMS, a page listing all openings.
- The public page in other languages; automatic deletion of old applicants.
- Uploading video files (link them); assignments marked by a person; Report Center section.
