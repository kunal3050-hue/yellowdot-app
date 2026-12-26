/**
 * seedStaffChecklistsDemo.js — demo checklists for Staff Checklists
 * ─────────────────────────────────────────────────────────────────────
 * Called from seedEmulator.js (emulator only). One checklist of each kind:
 *   • Opening checks      daily, every teacher, Butterfly Room, due 09:00 (one photo item)
 *   • Closing checks      daily, reception, one shared run, due 18:30
 *   • Kitchen hygiene     weekly audit on Friday, centre admin + reception, shared
 *   • Fire safety         monthly audit on the 1st, the centre admin
 *   • New staff joining   onboarding, started for "Kavya (new helper)"
 *   • Annual day prep     one-off, the principal and teachers, due next week
 * plus the last seven school days of daily runs, mostly done, one late and
 * one never finished, so Today, History and Report Center have something to
 * show. Runs are made by the service itself, as the scheduler would.
 */

const svc = require("../services/staffChecklistService");

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isSunday = iso => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;
const BY = { createdBy: "demo-principal", updatedBy: "demo-principal", updatedByName: "Priya Principal" };

let n = 0;
const item = (text, photoRequired = false) => ({ id: `seeditem${String(++n).padStart(3, "0")}`, text, photoRequired });

async function seedStaffChecklists({ db, SCHOOL_ID, TODAY_ISO }) {
  const created = `${addDays(TODAY_ISO, -10)}T08:00:00.000Z`;
  const defs = [
    { id: "chk-opening", kind: "daily", title: "Opening checks", completion: "each",
      items: [item("Classroom aired and lights on"), item("Toys and floor wiped"), item("Toilets clean and stocked", true), item("Gate checked and register ready")],
      schedule: { days: ["mon", "tue", "wed", "thu", "fri", "sat"], dueTime: "09:00" },
      assign: { roles: ["teacher"], userIds: [], classId: "cls-butterfly", className: "Butterfly Room" } },
    { id: "chk-closing", kind: "daily", title: "Closing checks", completion: "anyone",
      items: [item("Every child picked up"), item("Windows and back door locked"), item("Fans and lights off"), item("Main gate locked")],
      schedule: { days: ["mon", "tue", "wed", "thu", "fri"], dueTime: "18:30" },
      assign: { roles: ["reception"], userIds: [], classId: "", className: "" } },
    { id: "chk-kitchen", kind: "audit", title: "Kitchen hygiene", completion: "anyone",
      items: [item("Fridge below 5°C"), item("Nothing past its date"), item("Counters and sink sanitised", true), item("Pest check done")],
      schedule: { frequency: "weekly", weekday: "fri", dueTime: "15:00" },
      assign: { roles: [], userIds: ["demo-centeradmin", "demo-reception"], classId: "", className: "" } },
    { id: "chk-fire", kind: "audit", title: "Fire safety", completion: "each",
      items: [item("Extinguisher pressure in the green", true), item("Exit signs lit"), item("Exits clear"), item("First-aid box stocked")],
      schedule: { frequency: "monthly", dayOfMonth: 1, dueTime: "12:00" },
      assign: { roles: [], userIds: ["demo-centeradmin"], classId: "", className: "" } },
    { id: "chk-onboarding", kind: "onboarding", title: "New staff joining", completion: "anyone",
      items: [item("ID proof and address proof collected"), item("Police verification submitted"), item("Child-safety training done"), item("ID card issued"), item("Added to the app")],
      schedule: { dueTime: "" },
      assign: { roles: [], userIds: ["demo-principal", "demo-centeradmin"], classId: "", className: "" } },
    { id: "chk-annual", kind: "oneoff", title: "Annual day prep", completion: "anyone",
      items: [item("Costumes counted"), item("Stage and sound booked"), item("Parent invites sent"), item("Seating plan done")],
      schedule: { dueDate: addDays(TODAY_ISO, 7), dueTime: "17:00" },
      assign: { roles: ["teacher"], userIds: ["demo-principal"], classId: "", className: "" } },
  ];
  for (const d of defs) {
    const { id, ...rest } = d;
    await db.collection("staffChecklists").doc(id).set({
      schoolId: SCHOOL_ID, ...rest, status: "active", createdAt: created, updatedAt: created, ...BY,
    });
  }
  svc._forget(SCHOOL_ID);

  // The last seven school days, then today.
  const days = [];
  for (let i = 7; i >= 1; i -= 1) { const d = addDays(TODAY_ISO, -i); if (!isSunday(d)) days.push(d); }
  for (const d of days) await svc.ensureRuns(SCHOOL_ID, d, { force: true });
  await svc.ensureRuns(SCHOOL_ID, TODAY_ISO, { force: true });

  // Finish the past runs: all on time, except one late and one left undone.
  const snap = await db.collection("staffChecklistRuns").where("schoolId", "==", SCHOOL_ID).get();
  let finished = 0;
  const past = snap.docs.filter(doc => doc.data().dueDate < TODAY_ISO && doc.data().kind === "daily")
    .sort((a, b) => a.data().dueDate.localeCompare(b.data().dueDate));
  for (const [i, doc] of past.entries()) {
    const r = doc.data();
    if (i === 1) continue;                          // never finished → overdue / missed
    const late = i === 3;
    const at = new Date(new Date(r.dueAt).getTime() + (late ? 40 : -20) * 60000).toISOString();
    const who = r.completion === "anyone" ? "demo-reception" : r.assigneeIds[0];
    const whoName = r.completion === "anyone" ? "Rhea Reception" : r.assigneeNames[0];
    const items = r.items.map(it => ({
      ...it, done: true, doneAt: at, doneBy: who, doneByName: whoName,
      // Photos are not seeded (no storage in the seed), so a photo item carries a note instead.
      note: it.photoRequired ? "Photo skipped in demo data" : "",
    }));
    await doc.ref.update({ items, doneCount: items.length, status: "done", completedAt: at, late });
    finished += 1;
  }

  // One onboarding in progress.
  const ob = await svc.startOnboarding(SCHOOL_ID, "chk-onboarding",
    { subjectName: "Kavya (new helper)", dueDate: addDays(TODAY_ISO, 5) }, { id: "demo-principal", name: "Priya Principal" });
  const obRef = db.collection("staffChecklistRuns").doc(ob.runIds[0]);
  const obRun = (await obRef.get()).data();
  const at = new Date().toISOString();
  const obItems = obRun.items.map((it, i) => (i < 2 ? { ...it, done: true, doneAt: at, doneBy: "demo-principal", doneByName: "Priya Principal" } : it));
  await obRef.update({ items: obItems, doneCount: 2 });

  return { checklists: defs.length, runs: (await db.collection("staffChecklistRuns").where("schoolId", "==", SCHOOL_ID).get()).size, finished };
}

module.exports = { seedStaffChecklists };
