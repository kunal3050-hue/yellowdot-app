# Module — Expense & Profit: implementation plan

**Status:** built (branch `feat/expense-profit`). **Plan tier:** every plan. **Date:** 2026-12-23. **Desktop only** (same recipe as Report Center).
**Who:** admin, center_owner, center_admin. Nobody else sees it.

Scope agreed with the owner on 2026-12-23. Finance was built and deleted twice for going past what
was asked (`29d19f9`, `710dfaf`), so the out-of-scope list below is part of the plan.

## What owners get

- **Expenses** — add an expense: date, category, amount (₹), paid to, payment mode (cash, UPI,
  bank, card, cheque), note, optional receipt photo/PDF. List with filters by month, category,
  status; monthly total by category.
- **Approval** — every expense is *Pending* until approved. Approvers can approve or reject (with a
  reason). Only **approved** expenses count towards totals and profit. A rejected expense can be
  edited and resubmitted; an approved one can be edited only by an approver, and the edit is logged.
- **Profit** — per month (and a 12-month trend):
  - **Income** = fee payments recorded in Billing (`feePayments`, by `paymentDate`), not voided.
  - **Expenses** = approved expenses, by category.
  - **Payroll** = gross of payslips in payroll runs that are `processed` or `locked` (not `draft`,
    not `reversed`), for that year/month.
  - **Profit** = Income − Expenses − Payroll, with margin %.
  - Read-only: nothing on this page writes to Billing or Payroll.

## Roles

Permission module `expense_profit`: `view, create, edit, delete, approve, export`.

| Role          | view | create | edit | delete | approve | export |
|---------------|------|--------|------|--------|---------|--------|
| admin         | ✓    | ✓      | ✓    | ✓      | ✓       | ✓      |
| center_owner  | ✓    | ✓      | ✓    | ✓      | ✓       | ✓      |
| center_admin  | ✓    | ✓      | own pending | own pending | — | ✓   |

An approver's own expense is approved on save (single-owner schools would otherwise be stuck).
A center_admin's expense waits for admin/center_owner.

## Categories (fixed list in v1)

Rent, Electricity & water, Internet & phone, Teaching materials, Stationery & printing, Food &
snacks, Cleaning & housekeeping, Repairs & maintenance, Transport & fuel, Marketing, Events &
celebrations, Equipment & furniture, Software & subscriptions, Professional fees, Taxes & licences,
Other. (Salaries are **not** a category — they come from Payroll, so they are never counted twice.)

## Data (Firestore)

New names, none of them the twelve orphaned finance collections:

- `expenses/{id}` — `schoolId`, `centerId`, `date` (YYYY-MM-DD, local time), `month` (YYYY-MM),
  `category`, `amount` (rupees, 2 dp), `paidTo`, `paymentMode`, `note`, `receipt` (storage path,
  name, type), `status` (`pending | approved | rejected`), `rejectReason`, `createdBy`,
  `approvedBy`, `approvedAt`, timestamps.
- `expenseAuditLog/{id}` — `expenseId`, `action` (create, edit, approve, reject, delete), `before`,
  `after`, `by`, `at`.
- Firestore rules: deny client access (backend-only via Admin SDK, as other modules).

Carried forward from `f1796e9` / Billing: sums in integer paise via `billingMoney.js`, local-time
date formatting, and every read/write by id checks `schoolId` (the IDOR the old finance code had).

## Backend (`yellowdot-backend`)

- `services/expenseService.js` — CRUD, approve/reject, audit log, monthly totals.
- `services/profitService.js` — month and 12-month P&L reading `feePayments`, `expenses`,
  `payrollRuns`/`payslips`. Pure arithmetic split out so it is unit-tested without Firestore.
- `routes/expenseRoutes.js` — `/api/expenses`, `/api/expenses/:id/approve|reject`,
  `/api/expenses/receipt` (upload), `/api/profit?month=YYYY-MM`, `/api/profit/trend`,
  CSV export. Guarded by `expense_profit.*`. No plan gate: every plan, like Report Center.
- Roles: `roleService.SYSTEM_ROLES` + `MODULE_ROUTE_MAP` (`expense_profit: ["expense-profit"]`),
  **and** `scripts/seedEmulator.js`; `scripts/grantExpenseProfitRbac.js` for live role docs
  (add-only, backup copied to `/opt/yd/backups`).
- Seed: `scripts/seedExpenseDemo.js` — a few months of expenses in mixed states.
- Tests: approval rules, own-pending edit rule, schoolId isolation, P&L arithmetic (paise exact,
  draft/reversed payroll excluded, voided payments excluded, salaries not double-counted).

## Frontend (`yellowdot-frontend`)

- `/expense-profit` with tabs **Expenses** and **Profit**; `pages/expenseProfit/`.
- `App.jsx` route + `platform/registry` entry (no `surfaces.care`), sidebar, Control Center card
  with `desktopOnly: true`, phone gate screen via `useIsMobile()`, `permissions-baseline.json`.
- Profit tab: month picker, four stat tiles (income, expenses, payroll, profit), expenses by
  category, 12-month income/cost/profit chart.

## Out of scope for v1

Invoices, refunds, budgets, recurring expenses, vendors, GST/tax reports, manual income entries,
bank reconciliation, schedulers, staff (teacher) submissions, phone app.

## Decisions taken while building

1. Plan tier — every plan (no `platform/features` entry). Fee income and payroll are simply zero
   for a school whose plan has no Billing or Payroll.
2. Payroll cost — gross pay of `processed` / `locked` runs (`payrollRuns.totals.gross`).
3. Reject works on pending expenses only; an approver corrects an approved one by editing or
   deleting it (both logged in `expenseAuditLog`).
4. Firestore and Storage rules need no change: both deny by default, and receipts live under
   `expense-receipts/{schoolId}/` in the private file store, served only through the API.
