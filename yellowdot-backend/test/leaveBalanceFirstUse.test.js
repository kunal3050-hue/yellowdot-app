/**
 * leaveBalanceFirstUse.test.js — leave for a year nobody has opened yet
 *
 * Applying used to save the request and then fail with a 500, because the
 * balance transaction read again after writing. Runs against the emulator.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const svc    = require("../services/leaveService");

const S = `lb-${Date.now()}`;
const staffId = `${S}-stf`;

test("the first request of a year is saved against that year's real entitlement", async () => {
  await db.collection("staff").doc(staffId).set({ staffId, schoolId: S, displayName: "Tara" });
  const type = (await svc.listTypes({ schoolId: S })).find(t => t.requiresApproval && t.annualEntitlement > 0 && t.gender === "any");
  const ask = (fromDate, toDate) => svc.createRequest({ staffId, leaveTypeId: type.leaveTypeId, fromDate, toDate }, { schoolId: S });
  const balance = async () => (await svc.getBalancesForStaff({ schoolId: S, staffId, year: 2031 })).find(b => b.leaveTypeId === type.leaveTypeId);

  const first = await ask("2031-01-06", "2031-01-07");
  assert.equal(first.status, "pending");
  let b = await balance();
  assert.equal(b.entitled, type.annualEntitlement);
  assert.equal(b.pending, first.days);

  await svc.decideRequest(first.requestId, { decision: "approved", approverId: "x", approverName: "X" });
  // Attendance is marked on the days asked for, not a day early.
  const marked = await db.collection("staffAttendance").where("staffId", "==", staffId).get();
  assert.deepEqual(marked.docs.map(d => d.data().date).sort(), ["2031-01-06", "2031-01-07"]);
  const second = await ask("2031-02-03", "2031-02-03");
  b = await balance();
  assert.equal(b.used, first.days);
  assert.equal(b.pending, second.days);
});
