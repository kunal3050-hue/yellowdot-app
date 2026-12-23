/**
 * billing.js — Module Registry · Billing & Payments
 * ─────────────────────────────────────────────────────────────────────
 * PLATFORM ARCHITECTURE §5 — see docs/platform-architecture/PLATFORM_ARCHITECTURE.md
 *
 * ── One routeKey, three capability tiers ──────────────────────────────────────
 * Every route here sits behind the single `billing` routeKey: reaching the
 * module at all is `billing.view`. The tiers inside it are capabilities on the
 * individual routes, not separate routeKeys, which is the same shape the
 * Certificates module uses and for the same reason — splitting the write
 * screens onto their own routeKeys would put the gate in the sidebar instead
 * of on the action, and the front desk would lose the screen it needs most.
 *
 *   billing.view    read what a family owes, and a bill (front desk and up)
 *   billing.create  record a payment received; raise an invoice
 *   billing.edit    maintain the fee catalogue (the accountant tier)
 *   billing.delete  THE REVERSAL TIER — void an invoice, credit one, reverse a
 *                   payment, read the audit trail, change the payee. Not a row
 *                   delete: nothing in this module is ever hard-deleted.
 *
 * The API enforces the same four tiers independently in routes/billingRoutes.js
 * with authorize(), so hiding a button is never the only thing standing between
 * a role and someone else's money.
 *
 * The parent-facing view (/parent-fees) is deliberately absent from here: parent
 * routes live in src/modules/parent/routes/parentRoutes.jsx, which this registry
 * does not describe, and verify-registry.mjs reads that file separately.
 */

import { defineModule } from "../defineModule.js";

export const billingModule = defineModule({
  id: "billing",
  label: "Billing & Payments",
  icon: "Wallet",
  category: "billing",
  capability: "billing.view",
  actions: ["view", "create", "edit", "delete"],
  // Care tile. Gated on billing.view like everything else here, so it reaches
  // Accountant, Admin, Centre Admin, Centre Owner and Reception - whoever the
  // role doc already grants - and stays invisible to Teacher, who holds no
  // billing key. The tile lands on /billing; invoices and fee plans are one
  // tap further in, which is why Invoices gets no tile of its own.
  surfaces: {
    care: {
      order: 80,
      roles: { accountant: 10, admin: 70, center_admin: 70, center_owner: 70, reception: 70 },
    },
  },
  keywords: [
    "billing", "payments", "fees", "fee", "invoice", "invoices", "receipt",
    "receipts", "outstanding", "balance", "collection", "collections", "due",
    "overdue", "upi", "cash", "cheque", "credit note", "refund", "tuition",
    "daycare fee", "transport fee", "fee plan", "fee structure", "money",
  ],
  routes: [
    {
      path: "/billing", routeKey: "billing", label: "Billing", icon: "Wallet",
      nav: [{ category: "billing", order: 10, exact: true }],
      grid: { section: "students", label: "Billing", icon: "Wallet",
              description: "Fee plans, invoices, payments and who still owes what." },
    },
    {
      path: "/billing/invoices", routeKey: "billing", label: "Invoices", icon: "Receipt",
      nav: [{
        category: "billing", order: 20,
        // A receipt is reached from an invoice, so the Invoices item stays lit
        // while one is open rather than the sidebar losing its place.
        matchPaths: ["/billing/invoices", "/billing/receipts"],
      }],
    },
    {
      path: "/billing/plans", routeKey: "billing", label: "Fee Plans", icon: "ListChecks",
      nav: [{ category: "billing", order: 30 }],
    },
    // Detail and form routes: reached from the list screens, so no nav entry
    // and no grid card. All read-tier as far as the routeKey goes — the write
    // affordances are gated by capability inside each page, and again by the
    // API, which is the same split /certificates/issue uses.
    //
    // The two form routes were dialogs until 2026-11-25. They outgrew them:
    // each has two or more sections, and the invoice form grows a row per
    // charge, so the total and the submit button sat below the fold of a
    // scrolling modal. Pages match /certificates/issue and
    // /staff/employees/new. Short confirmations in this module — void, credit
    // note, reverse a payment — are still dialogs on purpose.
    { path: "/billing/invoices/new",        routeKey: "billing", capability: "billing.create" },
    { path: "/billing/plans/new",           routeKey: "billing", capability: "billing.edit" },
    { path: "/billing/plans/:planId/edit",  routeKey: "billing", capability: "billing.edit" },
    { path: "/billing/invoices/:invoiceId", routeKey: "billing" },
    // The printable bill. Same routeKey as the register page it sits
    // behind: whoever may read an invoice may print it.
    { path: "/billing/invoices/:invoiceId/print", routeKey: "billing" },
    { path: "/billing/receipts/:paymentId", routeKey: "billing" },
  ],
});

/**
 * Expense & Profit — the school's expenses (each waits for an owner or admin
 * to approve it) and the month's profit: fee payments from Billing minus
 * approved expenses and payroll. Reads Billing and Payroll, never writes to
 * them. Desktop only: no `surfaces.care`, so the phone Care tab never lists
 * it, and the page asks for a computer on a phone-sized screen.
 */
export const expenseProfitModule = defineModule({
  id: "expense_profit",
  label: "Expense & Profit",
  icon: "PiggyBank",
  category: "billing",
  capability: "expense_profit.view",
  actions: ["view", "create", "edit", "delete", "approve", "export"],
  desktopOnly: true,
  keywords: [
    "expense", "expenses", "spend", "spending", "cost", "costs", "profit", "loss",
    "p&l", "profit and loss", "margin", "rent", "electricity", "bills", "receipt",
    "vendor", "approve expense", "income", "money",
  ],
  routes: [
    {
      path: "/expense-profit", routeKey: "expense-profit", label: "Expense & Profit", icon: "PiggyBank",
      nav: [{ category: "billing", order: 40 }],
      grid: { section: "students", label: "Expense & Profit", icon: "PiggyBank",
              description: "Record expenses with receipts, approve them, and see the month's profit." },
    },
  ],
});

/**
 * Discounts, Late Fees, Refunds & GST — rules Billing applies when it raises a
 * bill (sibling discount, concessions, GST per fee type), the late fee it adds
 * to overdue bills, and refunds against payments with approval. Desktop only.
 */
export const feeAdjustmentsModule = defineModule({
  id: "fee_adjustments",
  label: "Discounts, Late Fees, Refunds & GST",
  icon: "BadgePercent",
  category: "billing",
  capability: "fee_adjustments.view",
  actions: ["view", "create", "edit", "approve", "export"],
  desktopOnly: true,
  keywords: [
    "discount", "discounts", "sibling discount", "concession", "scholarship", "staff child",
    "late fee", "late fees", "fine", "penalty", "overdue", "waive", "refund", "refunds",
    "gst", "tax", "cgst", "sgst", "gstin", "sac",
  ],
  routes: [
    {
      path: "/fee-adjustments", routeKey: "fee-adjustments", label: "Discounts & GST", icon: "BadgePercent",
      nav: [{ category: "billing", order: 50 }],
      grid: { section: "students", label: "Discounts & GST", icon: "BadgePercent",
              description: "Sibling discounts, concessions, late fees, refunds and GST on fees." },
    },
  ],
});

/**
 * Daycare Extra Hours — time a daycare child spends outside their hours (from
 * attendance check-in/out), priced by grace + per-started-block rule, reviewed
 * by an admin and billed on the child's next invoice. Parents see the log and
 * get a push (/parent-extra-hours). Desktop only.
 */
export const extraHoursModule = defineModule({
  id: "extra_hours",
  label: "Daycare Extra Hours",
  icon: "Timer",
  category: "billing",
  capability: "extra_hours.view",
  actions: ["view", "edit", "approve", "export"],
  desktopOnly: true,
  keywords: [
    "extra hours", "extra time", "late pickup", "late pick-up", "overtime", "daycare hours",
    "after hours", "early drop", "hourly charge", "late collection",
  ],
  routes: [
    {
      path: "/extra-hours", routeKey: "extra-hours", label: "Extra Hours", icon: "Timer",
      nav: [{ category: "billing", order: 55 }],
      grid: { section: "students", label: "Extra Hours", icon: "Timer",
              description: "Daycare time outside each child's hours, reviewed and billed on the next invoice." },
    },
  ],
});

export default [billingModule, expenseProfitModule, feeAdjustmentsModule, extraHoursModule];
