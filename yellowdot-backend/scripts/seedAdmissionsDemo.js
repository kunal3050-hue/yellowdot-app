/**
 * seedAdmissionsDemo.js — demo enquiries for Admissions & Enquiries (module 37)
 * ─────────────────────────────────────────────────────────────────────
 * Called from seedEmulator.js (emulator only). Every stage, several sources,
 * follow-ups due today and overdue, a lost one and an admitted one, so the
 * list, the board, the follow-ups tab and the numbers all have something to
 * show. Anita Desai (9123456780) is also the expected visitor vis-002, so
 * signing her in on Visitors offers to attach the tour to her enquiry.
 */

const PRINCIPAL = { id: "demo-principal", name: "Priya Principal" };
const CADMIN    = { id: "demo-centeradmin", name: "Chandra Admin" };

function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function seedAdmissions({ db, SCHOOL_ID, CENTER_ID, TODAY_ISO, students = [] }) {
  const at = days => `${addDays(TODAY_ISO, -days)}T10:30:00.000Z`;
  const fu = days => addDays(TODAY_ISO, days);
  const admittedStudent = students[0]?.id || students[0]?.studentId || "";

  const rows = [
    { child: "Ishaan Mehta",   parent: "Kavita Mehta",   rel: "Mother", phone: "9820011122", src: "walk_in",  stage: "new",         far: "new",         ago: 0,  next: fu(1),  to: PRINCIPAL, cls: "Playgroup" },
    { child: "Navya Kulkarni", parent: "Rahul Kulkarni", rel: "Father", phone: "9820033344", src: "whatsapp", stage: "new",         far: "new",         ago: 1,  next: fu(0),  to: null,      cls: "Nursery" },
    { child: "Arjun Rao",      parent: "Sneha Rao",      rel: "Mother", phone: "9820055566", src: "website",  stage: "contacted",   far: "contacted",   ago: 3,  next: fu(0),  to: PRINCIPAL, cls: "Playgroup" },
    { child: "Zara Shaikh",    parent: "Imran Shaikh",   rel: "Father", phone: "9820077788", src: "referral", stage: "contacted",   far: "contacted",   ago: 6,  next: fu(-2), to: CADMIN,    cls: "Daycare", referredBy: "Meera Parent" },
    { child: "Riya Desai",     parent: "Anita Desai",    rel: "Mother", phone: "9123456780", src: "phone",    stage: "tour_booked", far: "tour_booked", ago: 4,  next: fu(0),  to: PRINCIPAL, cls: "Playgroup" },
    { child: "Vivaan Joshi",   parent: "Pooja Joshi",    rel: "Mother", phone: "9820099900", src: "social",   stage: "tour_booked", far: "tour_booked", ago: 8,  next: fu(3),  to: CADMIN,    cls: "Nursery" },
    { child: "Aadhya Pillai",  parent: "Suresh Pillai",  rel: "Father", phone: "9821011122", src: "walk_in",  stage: "toured",      far: "toured",      ago: 10, next: fu(-1), to: PRINCIPAL, cls: "Daycare" },
    { child: "Krish Malhotra", parent: "Neha Malhotra",  rel: "Mother", phone: "9821033344", src: "event",    stage: "form_given",  far: "form_given",  ago: 12, next: fu(2),  to: PRINCIPAL, cls: "Playgroup" },
    { child: "Sara Thomas",    parent: "Linda Thomas",   rel: "Mother", phone: "9821055566", src: "referral", stage: "admitted",    far: "admitted",    ago: 20, next: "",     to: PRINCIPAL, cls: "Nursery", studentId: admittedStudent },
    { child: "Dev Agarwal",    parent: "Mohit Agarwal",  rel: "Father", phone: "9821077788", src: "website",  stage: "lost",        far: "toured",      ago: 15, next: "",     to: CADMIN,    cls: "Daycare", lostReason: "fees" },
    { child: "Tara Banerjee",  parent: "Rita Banerjee",  rel: "Mother", phone: "9821099900", src: "phone",    stage: "lost",        far: "contacted",   ago: 35, next: "",     to: null,      cls: "Playgroup", lostReason: "distance" },
    { child: "Ayaan Khan",     parent: "Farah Khan",     rel: "Mother", phone: "9822011122", src: "walk_in",  stage: "contacted",   far: "contacted",   ago: 40, next: fu(-5), to: null,      cls: "Nursery" },
  ];

  const batch = db.batch();
  let activities = 0;
  rows.forEach((r, i) => {
    const id = `enq-${String(i + 1).padStart(3, "0")}`;
    const created = at(r.ago);
    const touched = at(Math.max(r.ago - 1, 0));
    batch.set(db.collection("enquiries").doc(id), {
      schoolId: SCHOOL_ID, centerId: CENTER_ID,
      childName: r.child, childDob: "", childGender: "", classSought: r.cls, startMonth: "",
      parentName: r.parent, relation: r.rel, phone: r.phone, phoneKey: r.phone.slice(-10), email: "",
      locality: "", source: r.src, referredBy: r.referredBy || "",
      assignedTo: r.to, stage: r.stage, furthestStage: r.far, nextFollowUpAt: r.next,
      lostReason: r.lostReason || "", lostNote: "", studentId: r.studentId || "", visitorIds: [],
      lastActivityAt: touched, stageChangedAt: touched,
      admittedAt: r.stage === "admitted" ? touched : "", lostAt: r.stage === "lost" ? touched : "",
      createdAt: created, createdBy: "demo-principal", createdByName: "Priya Principal",
      updatedAt: touched, updatedBy: "demo-principal",
    });
    const log = (type, text, extra = {}, when = created) => {
      batch.set(db.collection("enquiryActivity").doc(`${id}-${++activities}`), {
        schoolId: SCHOOL_ID, enquiryId: id, type, text, fromStage: "", toStage: "",
        at: when, by: "demo-principal", byName: "Priya Principal", ...extra,
      });
    };
    log("created", r.src === "walk_in" ? "Came in asking about the morning batch." : "");
    if (r.far !== "new") {
      log("call", "Spoke about timings and the daily routine.", {}, touched);
      log("stage_change", "", { fromStage: "new", toStage: r.stage === "lost" ? r.far : r.stage }, touched);
    }
    if (r.stage === "lost") log("stage_change", r.lostReason === "fees" ? "Fees" : "Distance or location", { fromStage: r.far, toStage: "lost" }, touched);
  });
  await batch.commit();
  return { enquiries: rows.length, activities };
}

module.exports = { seedAdmissions };
