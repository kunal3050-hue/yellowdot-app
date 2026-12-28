/**
 * seedFranchiseDemo.js — demo head office for Franchise Management
 * ─────────────────────────────────────────────────────────────────────
 * Called from seedEmulator.js (emulator only). hq@demo.local signs in as the
 * head office of two franchises: the demo school, and a second small school.
 * The demo school has an agreement close to renewal; the second has none yet,
 * and both have last month's fees, so every step can be tried from the pages.
 */

const ORG = "demo-franchise";
const SECOND = "demo-nerul";

async function seedFranchise({ db, auth, SCHOOL_ID, TODAY_ISO, password }) {
  const patch = { email: "hq@demo.local", displayName: "Hema Headoffice", emailVerified: true };
  try { await auth.updateUser("demo-hq", patch); }
  catch { await auth.createUser({ uid: "demo-hq", password, ...patch }); }

  const now = new Date().toISOString();
  const [y, m] = TODAY_ISO.split("-").map(Number);
  const month = ago => new Date(Date.UTC(y, m - 1 - ago, 1)).toISOString().slice(0, 7);
  const inDays = n => new Date(Date.parse(`${TODAY_ISO}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

  const batch = db.batch();
  const set = (col, id, data) => batch.set(db.collection(col).doc(id), data);
  set("tenants", SECOND, { tenantId: SECOND, schoolName: "Little Steps Nerul", city: "Navi Mumbai", slug: SECOND, status: "active", subscriptionPlan: "professional", createdAt: now });
  ["Aarav", "Diya", "Kabir", "Myra", "Reyansh"].forEach((name, i) => set("students", `nerul-${i + 1}`, {
    studentId: `nerul-${i + 1}`, schoolId: SECOND, studentName: name, class: "Nursery", status: "Active", admissionDate: "2025-06-01", createdAt: now,
  }));
  for (const [school, base] of [[SCHOOL_ID, 24000], [SECOND, 9500]]) {
    for (const ago of [2, 1]) {
      for (const n of [1, 2, 3]) {
        const id = `fr-${school}-${ago}-${n}`;
        set("feePayments", id, {
          paymentId: id, schoolId: school, amount: base + n * 500, paymentDate: `${month(ago)}-0${n + 3}`, paymentMode: "upi",
          receiptNumber: `FR-${ago}${n}`, invoiceId: "", studentId: "", studentName: "Demo payment", reversed: false, createdAt: now,
        });
      }
    }
  }
  set("franchiseOrgs", ORG, {
    name: "Little Steps", status: "active", memberEmails: ["hq@demo.local"], schoolIds: [SCHOOL_ID, SECOND],
    createdAt: now, createdBy: "seed", updatedAt: now, updatedBy: "seed",
  });
  set("franchises", `${ORG}__${SCHOOL_ID}`, {
    orgId: ORG, schoolId: SCHOOL_ID, ownerName: "Omar Owner", ownerPhone: "9800000000", ownerEmail: "owner@demo.local",
    territory: "Seawoods", franchiseFee: 500000, startDate: "2024-02-01", endDate: inDays(45), status: "active",
    terms: { method: "percent", rate: 10, minimum: 5000, gstPercent: 18 }, notes: "Wants a second centre.",
    agreement: null, issuedCount: 0, createdAt: now, createdBy: "seed", updatedAt: now, updatedBy: "seed",
  });
  await batch.commit();
  return 2;
}

module.exports = { seedFranchise };
