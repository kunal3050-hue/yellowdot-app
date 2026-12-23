/**
 * seedExpenseDemo.js — demo expenses for Expense & Profit
 * ─────────────────────────────────────────────────────────────────────
 * Called from seedEmulator.js (emulator only). Three months of expenses in
 * every state: approved ones by the owner (approved on save), a center admin's
 * pending ones waiting for approval, and one rejected with a reason, so the
 * list, the approval queue and the Profit tab all have something to show.
 * Fee income and payroll on the Profit tab come from Billing and Payroll.
 */

const OWNER  = { id: "demo-owner",       name: "Omar Owner" };
const CADMIN = { id: "demo-centeradmin", name: "Chandra Admin" };

/** YYYY-MM-DD `months` months before TODAY_ISO, on `day` (clamped to that month). */
function dayIn(TODAY_ISO, months, day) {
  const [y, m] = TODAY_ISO.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const todayDay = Number(TODAY_ISO.slice(8, 10));
  const d = Math.min(day, last, months === 0 ? todayDay : last);
  first.setUTCDate(d);
  return first.toISOString().slice(0, 10);
}

async function seedExpenses({ db, SCHOOL_ID, CENTER_ID, TODAY_ISO }) {
  const rows = [];
  for (const ago of [2, 1, 0]) {
    rows.push(
      { ago, day: 1,  category: "rent",       amount: 45000,   paidTo: "Sunrise Estates",     mode: "bank",   by: OWNER,  status: "approved" },
      { ago, day: 5,  category: "utilities",  amount: 6240.5,  paidTo: "MSEDCL",              mode: "upi",    by: OWNER,  status: "approved" },
      { ago, day: 6,  category: "internet",   amount: 1179,    paidTo: "Airtel Broadband",    mode: "upi",    by: OWNER,  status: "approved" },
      { ago, day: 9,  category: "food",       amount: 3850,    paidTo: "Fresh Mart",          mode: "cash",   by: CADMIN, status: "approved" },
      { ago, day: 12, category: "cleaning",   amount: 2200,    paidTo: "Sparkle Services",    mode: "cash",   by: CADMIN, status: "approved" },
    );
  }
  rows.push(
    { ago: 1, day: 18, category: "events",     amount: 7600,  paidTo: "Party Props",        mode: "upi",  by: CADMIN, status: "approved", note: "Diwali celebration" },
    { ago: 0, day: 3,  category: "teaching",   amount: 4325.75, paidTo: "Kids Learning Co.", mode: "card", by: CADMIN, status: "pending", note: "Flash cards and puzzles" },
    { ago: 0, day: 4,  category: "repairs",    amount: 1800,  paidTo: "Ramesh Electricals", mode: "cash", by: CADMIN, status: "pending", note: "Fan in Butterfly Room" },
    { ago: 0, day: 2,  category: "marketing",  amount: 12000, paidTo: "PrintHub",           mode: "upi",  by: CADMIN, status: "rejected", note: "Hoarding", rejectReason: "Quote not agreed yet" },
    { ago: 0, day: 1,  category: "stationery", amount: 940,   paidTo: "City Stationers",    mode: "cash", by: CADMIN, status: "pending" },
  );

  const batch = db.batch();
  rows.forEach((r, i) => {
    const date = dayIn(TODAY_ISO, r.ago, r.day);
    const at = `${date}T11:00:00.000Z`;
    const approved = r.status === "approved";
    batch.set(db.collection("expenses").doc(`demo-exp-${String(i + 1).padStart(2, "0")}`), {
      schoolId: SCHOOL_ID, centerId: CENTER_ID,
      date, month: date.slice(0, 7), category: r.category, amount: r.amount,
      paidTo: r.paidTo, paymentMode: r.mode, note: r.note || "", receipt: null,
      status: r.status, rejectReason: r.rejectReason || "",
      createdBy: r.by.id, createdByName: r.by.name,
      approvedBy: approved ? OWNER.id : "", approvedByName: approved ? OWNER.name : "", approvedAt: approved ? at : "",
      rejectedBy: r.status === "rejected" ? OWNER.id : "", rejectedByName: r.status === "rejected" ? OWNER.name : "",
      createdAt: at, updatedAt: at,
    });
  });
  await batch.commit();
  return {
    expenses: rows.length,
    pending: rows.filter(r => r.status === "pending").length,
  };
}

module.exports = { seedExpenses };
