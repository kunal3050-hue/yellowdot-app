/**
 * leaveOtherSchool.test.js — another school's employee is "not found"
 *
 * Asking for leave balances with a staff id from another school used to return
 * that person's name, and to save new balance rows for them under the asker's
 * school. Runs against the emulator.
 */
const test   = require("node:test");
const assert = require("node:assert");
const { db } = require("../firebaseAdmin");
const svc    = require("../services/leaveService");

const MINE = `lo-mine-${Date.now()}`, OTHER = `lo-other-${Date.now()}`;
const staffId = `${OTHER}-stf`;

test("leave balances and requests refuse another school's employee", async () => {
  await db.collection("staff").doc(staffId).set({ staffId, schoolId: OTHER, displayName: "Neha" });
  const [type] = await svc.listTypes({ schoolId: MINE });

  await assert.rejects(svc.getBalancesForStaff({ schoolId: MINE, staffId, year: 2031 }), /Staff not found/);
  await assert.rejects(svc.createRequest({ staffId, leaveTypeId: type.leaveTypeId, fromDate: "2031-01-06", toDate: "2031-01-06" }, { schoolId: MINE }), /Staff not found/);
  for (const c of ["leaveBalances", "leaveRequests"]) {
    assert.ok((await db.collection(c).where("schoolId", "==", MINE).get()).empty, `${c}: nothing saved`);
  }
  assert.ok((await svc.getBalancesForStaff({ schoolId: OTHER, staffId, year: 2031 })).length > 0, "their own school still can");
});
