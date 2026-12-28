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
  await seedPhase2({ SCHOOL_ID, TODAY_ISO, inDays });
  await seedPhase3({ inDays });
  return 2;
}

/** One published audit with a fix, and a week plan waiting in Lesson Plans, made the way the pages make them. */
async function seedPhase2({ SCHOOL_ID, TODAY_ISO, inDays }) {
  const audits = require("../services/franchiseAuditService");
  const shared = require("../services/franchiseCurriculumService");
  const lessons = require("../services/lessonPlanService");
  const org = { orgId: ORG, name: "Little Steps", schoolIds: [SCHOOL_ID, SECOND] };
  const actor = { userId: "demo-hq", email: "hq@demo.local", name: "Hema Headoffice" };

  const { auditId, sections } = await audits.startAudit(org, { schoolId: SCHOOL_ID, visitDate: inDays(-3) }, actor);
  const points = sections.flatMap(s => s.points);
  for (const [i, p] of points.entries()) {
    await audits.savePoint(org, auditId, p.id, i === 5 ? { result: "fail", note: "The camera by the back gate is off.", dueDate: inDays(10) }
      : i === 1 ? { result: "partly", note: "Old posters at reception." } : { result: "pass" });
  }
  await audits.saveSummary(org, auditId, "A warm, well-run school. Please sort out the back gate camera soon.");
  await audits.publish(org, auditId, actor);

  const ctx = shared.ctxOf(org, actor);
  const song = await lessons.createActivity({ title: "Little Steps welcome song", learningArea: "music", ageGroups: ["nursery"], durationMins: 10, objective: "Greet friends by name", materials: "None", steps: "Sit in a circle\nSing the song\nEach child waves when named" }, ctx);
  const item = a => ({ activityId: a.id, title: a.title, learningArea: a.learningArea, durationMins: a.durationMins, note: "" });
  const pick = lessons.STARTER_ACTIVITIES.slice(0, 4).map(item);
  const plan = await lessons.savePlan({
    level: "week", classId: "nursery", period: lessons.addDays(lessons.weekStart(TODAY_ISO), 7), theme: "Our community helpers", goals: "Name three people who help us.",
    days: { mon: [item(song), pick[0]], tue: [pick[1]], wed: [item(song), pick[2]], thu: [pick[3]], fri: [item(song)] },
  }, ctx);
  await shared.send(org, { kind: "plan", id: plan.id, schoolIds: [SCHOOL_ID] }, actor);
}

/** Three people who want a franchise: one new, one meeting today, one centre being opened. */
async function seedPhase3({ inDays }) {
  const enquiries = require("../services/franchiseEnquiryService");
  const org = { orgId: ORG, name: "Little Steps", schoolIds: [SECOND] };
  const actor = { userId: "demo-hq", email: "hq@demo.local", name: "Hema Headoffice" };
  const add = body => enquiries.create(org, { allowDuplicate: true, ...body }, actor);

  await add({ name: "Farah Demo", phone: "9800000101", city: "Panvel", source: "website", receivedOn: inDays(-1), details: "Runs a tuition centre. Wants to know the cost." });
  const meet = await add({ name: "Gopal Demo", phone: "9800000102", city: "Kharghar", source: "referral", receivedOn: inDays(-12), details: "Has 2,500 sq ft on the ground floor." });
  await enquiries.setStage(org, meet.enquiryId, { stage: "meeting" }, actor);
  await enquiries.addNote(org, meet.enquiryId, { text: "Visited the site. Good road, small parking area." }, actor);
  await enquiries.setNext(org, meet.enquiryId, { date: inDays(0), note: "Send the draft agreement" }, actor);
  const open = await add({ name: "Isha Demo", phone: "9800000103", email: "isha@demo.local", city: "Nerul", source: "event", receivedOn: inDays(-60) });
  await enquiries.setStage(org, open.enquiryId, { stage: "agreement" }, actor);
  const { tasks } = await enquiries.setOpening(org, open.enquiryId, { date: inDays(50) }, actor);
  for (const t of tasks.slice(0, 5)) await enquiries.saveTask(org, open.enquiryId, t.id, { done: true });
}

module.exports = { seedFranchise };
