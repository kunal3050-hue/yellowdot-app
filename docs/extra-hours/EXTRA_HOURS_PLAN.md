# Daycare Extra Hours billing (`extra_hours`)

Scope agreed with the owner on 2026-12-23.

## What it does
- **Extra time** = time a child in an extra-hours class spends outside their hours (the child's own hours, else the class's, else the default), read from the attendance check-in / check-out (`checkInAt` / `checkOutAt`, read in school time).
- **Hours are set one of two ways**, at every level (default, class, child): **Timing** (09:00–18:00; time before and after is extra) or **Total hours** (for example 9 h a day; the child can come at any time, and only time past the total is extra). Early drop-off applies to timings only. Hours saved before this choice existed are timings.
- **Price** = grace minutes come off the day's total; every *started* block after that is charged at the rate. Early drop-off can be counted or not.
- **Review**: each day's charge starts as *pending*. The counts on the page are the views. Owners/admins approve in one tap, change the amount (lower only, with a reason), waive (reason required) or reopen it on `/extra-hours`.
- **Billing**: approved charges dated before the run go on the child's next generated monthly invoice as one line, "Extra daycare hours · N days (…)", fee type `daycare`. It is added after discounts, so sibling discounts and concessions never reduce it; GST applies at the daycare rate. The charges are marked *billed* in the same transaction that writes the invoice. Voiding that invoice puts them back to *approved*. A charge waived or changed while invoices are being raised is re-read inside that transaction, so it is never billed at the old amount.
- **Parents** see `/parent-extra-hours` (Daily Care → Extra Hours) with the hours, the rule and each day, and get one push (`daycare_extra_hours`) when a charge is first recorded.

## How charges are found
- `attendanceService.checkOut` scans that child at once (fire-and-forget).
- `extraHoursScheduler` re-scans today and yesterday every 30 minutes for schools with the rule on (catches bulk marking and later edits).
- "Recalculate period" on the Charges tab re-scans up to 62 days.
- Scans are idempotent (`extraHoursCharges/{school}_{date}_{student}`) and never touch a reviewed charge. If the attendance is corrected (absent, earlier check-out), an unreviewed charge is updated or removed.

## Data
| Collection | Holds |
|---|---|
| `settings/extraHours_{schoolId}` | on/off, classes, default hours (`defaultMode` timing/total, `defaultStart`/`defaultEnd`, `defaultMinutes`), hours by class, grace, block, rate, chargeEarly |
| `daycareHours/{schoolId}_{studentId}` | a child's own hours: `mode`, `start`/`end` or `minutes` |
| `extraHoursCharges/{schoolId}_{date}_{studentId}` | one child's extra time on one day: times, minutes, blocks, computed/charged amount, status, review, invoice |

## Roles
`extra_hours` (view/edit/approve/export) for admin, center_owner, center_admin. Teachers, reception, accountant, parents: none.

## Package
Feature `EXTRA_HOURS`, in Thrive and above (`platform/features/catalog.js`); move it at `/platform/packages`. Schools without it get no scans, pushes or page.

## Release
1. Merge and deploy.
2. On the VPS: `node scripts/grantExtraHoursRbac.js` (dry run, every school), then `--confirm`; `docker cp` the backup from `/app/backups` to `/opt/yd/backups`.
3. In the app: Extra Hours → Rule. Tick the Daycare class, set hours, grace, block and rate, switch it on. Nothing is recorded until then.
