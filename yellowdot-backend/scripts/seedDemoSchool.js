/**
 * seedDemoSchool.js — "Little Stars Preschool", the school shown to prospects
 * ─────────────────────────────────────────────────────────────────────
 * Usage (from the repo root, with `npm run dev:local` running):
 *   npm run demo:school
 *
 * ⛔ Emulator only, like seedEmulator.js: assertEmulatorOnly() runs first.
 *
 * It copies the emulator's demo-school into a second tenant, `little-stars`,
 * and adds what a sales demo needs on top: names, a month of attendance, fees
 * and payments, notices, events, menus, chats and drawings.
 *
 * Copying means a module added to seedEmulator.js appears here too. Every id
 * is renamed, so the two schools never share a document, which also makes this
 * the local fixture for checking that one school cannot see another.
 *
 * Everyone is made up. Phone numbers start with 1, which no Indian mobile
 * does, so nothing here can ever ring or message a real person.
 */
const { assertEmulatorOnly } = require("../platform/devEnv/emulatorGuard");
assertEmulatorOnly("seedDemoSchool.js");

const { db, auth } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const { renamer, SCHOOL_ID, CENTER_ID, SOURCE_ID } = require("./lib/demoSchoolRename");

const PASSWORD = "demo1234";   // the emulator's own demo password
const NAME     = "Little Stars Preschool";
const iso      = d => d.toISOString().slice(0, 10);
const TODAY_ISO = schoolToday();
const shift    = n => { const d = new Date(`${TODAY_ISO}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const at       = (day, hhmm) => new Date(`${day}T${hhmm}:00+05:30`).toISOString();
const clock    = when => when.slice(11, 19);   // UTC, as attendanceService stores it
const isSunday = day => new Date(`${day}T00:00:00Z`).getUTCDay() === 0;

// One school's own data. Roles start from the defaults, tenants and settings are written
// below, and franchise records belong to the head office demo.
const SKIP = /^(roles|tenants|settings|franchise|_|royalty)/;
// Written again below with fuller data.
const REPLACED = new Set(["attendance", "feePayments"]);

const LOGINS = [
  { uid: "ls-owner",       email: "owner@littlestars.demo",      role: "center_owner" },
  { uid: "ls-principal",   email: "principal@littlestars.demo",  role: "admin" },
  { uid: "ls-centeradmin", email: "centeradmin@littlestars.demo", role: "center_admin" },
  { uid: "ls-teacher",     email: "teacher@littlestars.demo",    role: "teacher" },
  { uid: "ls-reception",   email: "reception@littlestars.demo",  role: "reception" },
  { uid: "ls-accountant",  email: "accountant@littlestars.demo", role: "accountant" },
  { uid: "ls-parent",      email: "parent@littlestars.demo",     role: "parent" },
];

async function commit(writes) {
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const [col, id, data] of writes.slice(i, i + 400)) batch.set(db.collection(col).doc(id), data);
    await batch.commit();
  }
  return writes.length;
}

/** Remove a previous run, so running it again gives today's data and no leftovers. */
async function clear(collections) {
  for (const c of collections) {
    if (c.id === "tenants") continue;
    const snap = await c.where("schoolId", "==", SCHOOL_ID).get();
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = db.batch();
      snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
  }
  // Staff alerts sit in a list under each person, so the query above misses them.
  for (const { uid } of LOGINS) {
    const snap = await db.collection("staffInbox").doc(`${SCHOOL_ID}__${uid}`).collection("items").get();
    for (const d of snap.docs) await d.ref.delete();
  }
}

async function copySchool(collections) {
  const found = [];
  for (const c of collections) {
    if (SKIP.test(c.id) || REPLACED.has(c.id)) continue;
    const snap = await c.where("schoolId", "==", SOURCE_ID).get();
    for (const d of snap.docs) found.push([c.id, d.id, d.data()]);
  }
  if (!found.some(([c]) => c === "students")) {
    throw new Error("demo-school is empty. Start it first with: npm run dev:local");
  }
  // The platform's super admin is not staff of any school.
  const rows = found.filter(([, id]) => id !== "demo-super");
  const rename = renamer(rows.map(([, id]) => id));
  return rows.map(([c, id, data]) => [c, rename(id), rename(data)]);
}

const FATHERS = ["Rohan", "Sameer", "Nikhil", "Aditya", "Varun", "Kunal", "Manish", "Siddharth", "Gaurav"];
const MOTHERS = ["Isha", "Pallavi", "Shruti", "Ritu", "Deepa", "Sonal", "Megha", "Aparna", "Jaya"];

/** Both parents for every child; the demo parent has two children in different rooms. */
function addParents(rows) {
  const kids = rows.filter(([c]) => c === "students").map(([, , d]) => d).sort((a, b) => a.studentId.localeCompare(b.studentId));
  kids.forEach((s, i) => {
    const mine = i < 2;                     // the first two are brother and sister
    const n = mine ? 0 : i;
    const last = kids[n].studentName.split(" ").slice(1).join(" ");
    if (mine) s.studentName = s.name = `${s.studentName.split(" ")[0]} ${last}`;
    s.fatherName = `${FATHERS[n % FATHERS.length]} ${last}`;
    s.motherName = `${MOTHERS[n % MOTHERS.length]} ${last}`;
    s.fatherWhatsApp = `10000${String(20000 + n)}`;
    s.motherWhatsApp = `10000${String(30000 + n)}`;
    s.motherEmail = mine ? "parent@littlestars.demo" : `family${n}@littlestars.demo`;
    s.status = "Active";
  });
  return kids;
}

/** Records copied before the shared surname was set carry the old one. */
function syncNames(rows, kids) {
  // Naps are copied unfinished; after two in the afternoon they are over.
  const over = at(TODAY_ISO, "14:15") < new Date().toISOString();
  for (const [c, , d] of rows) if (c === "napLogs" && over) Object.assign(d, { status: "done", duration: 75, mood: "Happy" });
  const byId = new Map(kids.map(s => [s.studentId, s.studentName]));
  for (const [c, , d] of rows) {
    if (c !== "students" && byId.has(d.studentId) && d.studentName) d.studentName = byId.get(d.studentId);
    if (c === "transportTrips") d.riders.forEach(r => { r.name = byId.get(r.studentId) || r.name; });
  }
}

function attendance(kids) {
  const rows = [];
  for (let back = 30; back >= 0; back--) {
    const day = shift(-back);
    if (isSunday(day)) continue;
    kids.forEach((s, i) => {
      if (back === 0 && i % 9 === 8) return;                 // two still to mark today
      // The demo parent's children are always in today: their day is what is shown.
      const absent = (i * 7 + back * 5) % 13 === 0 && !(back === 0 && i < 2);
      const late   = !absent && (i + back) % 11 === 0;
      const inAt   = at(day, `${late ? "09" : "08"}:${String(late ? 20 : 30 + (i * 3 + back * 7) % 25).padStart(2, "0")}`);
      const outAt  = at(day, `16:${String(30 + (i * 2 + back * 3) % 25).padStart(2, "0")}`);
      const left   = !absent && (back > 0 || outAt < new Date().toISOString());
      const here   = !absent && (back > 0 || inAt < new Date().toISOString());
      const id = `ATT-${day}-${s.studentId}`;
      rows.push(["attendance", id, {
        entryId: id, date: day, studentId: s.studentId, studentName: s.studentName, class: s.class, classId: s.classId,
        status: absent ? "Absent" : late ? "Late" : "Present",
        checkIn: here ? clock(inAt) : "", checkInAt: here ? inAt : null, checkOut: left ? clock(outAt) : "", checkOutAt: left ? outAt : null,
        method: i % 3 ? "QR" : "Manual", markedBy: "ls-teacher", schoolId: SCHOOL_ID, centerId: CENTER_ID,
        createdAt: inAt, updatedAt: left ? outAt : inAt,
      }]);
    });
  }
  return rows;
}

// Drawings served by the app itself (yellowdot-frontend/public/demo).
const MOMENTS = [
  ["painting", "artwork", "Rainbow painting", "Mixed three colours without any help!"],
  ["blocks",   "photo",   "", "Our tallest tower yet: nine blocks before it fell."],
  ["garden",   "photo",   "", "Watering the tomato plants. The first flower is here!"],
  ["reading",  "photo",   "", "Story corner: everyone wanted the elephant book again."],
  ["music",    "photo",   "", "Shakers and drums in music circle."],
  ["kite",     "artwork", "Paper kite", "Folded, coloured and flown in the garden."],
];

async function moments(kids) {
  const journey = require("../services/journeyService");
  let n = 0;
  for (const [k, s] of kids.slice(0, 9).entries()) {
    for (const [m, [file, kind, title, caption]] of MOMENTS.entries()) {
      if ((k + m) % 3 && k > 1) continue;
      await journey.createEntry({
        studentId: s.studentId, studentName: s.studentName, classId: s.classId, date: shift(-(m * 4 + k % 3)),
        kind, mediaUrl: `/demo/${file}.svg`, caption,
        artworkTitle: title, artworkCategory: kind === "artwork" ? "craft" : "", sourceModule: "memories",
      }, { schoolId: SCHOOL_ID, centerId: CENTER_ID, actorUserId: "ls-teacher" });
      n++;
    }
  }
  return n;
}

/** Three past months and this one: mostly paid, a few part paid or overdue. */
async function fees() {
  const billing = require("../services/billingService");
  const ctx = { schoolId: SCHOOL_ID, centerId: CENTER_ID, actorUserId: "ls-accountant" };
  await billing.createPlan({ name: "Monthly tuition", feeType: "tuition", amount: 4500, effectiveFrom: shift(-160) }, ctx);
  await billing.createPlan({ name: "Meals", feeType: "meals", amount: 900, effectiveFrom: shift(-160), classes: ["Butterfly Room", "Rainbow Room"] }, ctx);
  await billing.updateSettings({ schoolName: NAME, dueDayOfMonth: 10 }, ctx);

  const [y, m] = TODAY_ISO.split("-").map(Number);
  let raised = 0, paid = 0;
  for (let back = 3; back >= 0; back--) {
    const period = iso(new Date(Date.UTC(y, m - 1 - back, 1))).slice(0, 7);
    raised += (await billing.generateForPeriod({ ...ctx, period })).createdCount;
    const invoices = (await billing.listInvoices({ schoolId: SCHOOL_ID, period }))
      .sort((a, b) => a.studentId.localeCompare(b.studentId));
    for (const [i, inv] of invoices.entries()) {
      const unpaid = back === 0 ? i % 3 === 2 : back === 1 && i === 7;
      if (unpaid) continue;
      const part = back === 0 && i % 6 === 4;
      const mode = ["upi", "bank_transfer", "cash"][i % 3];
      const day  = `${period}-${String(2 + (i % 9)).padStart(2, "0")}`;
      await billing.recordPayment({
        invoiceId: inv.invoiceId, amount: part ? Math.round(inv.balance / 2) : inv.balance, paymentMode: mode,
        reference: mode === "cash" ? "" : `DEMO${period.replace("-", "")}${String(i).padStart(3, "0")}`,
        paymentDate: day > TODAY_ISO ? TODAY_ISO : day,
      }, ctx);
      paid++;
    }
  }
  return { raised, paid };
}

async function noticesAndEvents() {
  const comms  = require("../services/communicationService");
  const events = require("../services/eventService");
  const ctx = { schoolId: SCHOOL_ID, actorUserId: "ls-principal" };
  const live = { status: "published", publishAt: at(shift(-2), "10:00") };
  await comms.createNotice({ title: "Fruit day this Friday", body: "Please send one washed fruit for our fruit salad activity.", type: "Event", ...live }, ctx);
  await comms.createNotice({ title: "Name labels, please", body: "Label bottles, tiffins and jackets so everything comes home.", type: "General", ...live }, ctx);
  await comms.createNotice({ title: "Gate closes at 9:15", body: "For the children's safety the main gate closes at 9:15 every morning.", type: "Safety", requireAck: true, ...live }, ctx);
  await comms.createAnnouncement({ title: "Our garden has its first tomato!", body: "Come and see it at pickup. The children have watered it every day.", type: "General" }, ctx);
  await comms.createHoliday({ title: "Staff planning day", startDate: shift(12), description: "School closed for children." }, ctx);
  await events.createEvent({ title: "Annual Day", description: "Songs, dances and a small play by every class.", eventDate: shift(18), startTime: "16:00", endTime: "18:00", venue: "School hall", rsvpRequired: true }, ctx);
  await events.createEvent({ title: "Grandparents' morning", description: "Stories and tea with our grandparents.", eventDate: shift(7), startTime: "10:00", endTime: "11:30", venue: "Garden" }, ctx);
}

const MENU = [
  ["Banana and milk", "Carrot sticks", "Vegetable khichdi"], ["Poha", "Apple slices", "Dal rice"], ["Idli", "Cucumber", "Lemon rice"],
  ["Besan chilla", "Papaya", "Curd rice"], ["Upma", "Orange", "Vegetable pulao"], ["Dosa", "Fruit salad", "Rajma rice"],
];
async function menus() {
  const svc = require("../services/foodMenuService");
  const ctx = { schoolId: SCHOOL_ID, centerId: CENTER_ID, actorUserId: "ls-principal" };
  for (let d = -5, k = 0; d < 2; d++) {
    if (isSunday(shift(d))) continue;
    const [breakfast, fruit, lunch] = MENU[k++ % MENU.length];
    for (const [mealType, itemName, unitType] of [["Breakfast", breakfast, "plate"], ["Mid-Morning", fruit, "pcs"], ["Dal Rice", lunch, "bowl"]]) {
      await svc.createMenu({ date: shift(d), mealType, itemName, unitType }, ctx);
    }
  }
  // Planned last week, so today's parent feed is not a list of menu changes.
  const planned = at(shift(-6), "11:00");
  const snap = await db.collection("foodMenus").where("schoolId", "==", SCHOOL_ID).get();
  if (snap.empty) throw new Error("No food menus were saved.");
  for (const d of snap.docs) await d.ref.update({ createdAt: planned, updatedAt: planned });
}

async function chats(kids) {
  const chat = require("../services/chatService");
  const teacher = { side: "school", userId: "ls-teacher", name: "Neha Kulkarni", role: "teacher" };
  const parent  = s => ({ side: "parent", userId: s === kids[0] ? "ls-parent" : `ls-family-${s.studentId}`, name: s.motherName, role: "parent" });
  const say = (s, from, text) => chat.postMessage({ text }, { student: s, sender: from });
  await say(kids[0], parent(kids[0]), "Good morning! He had a slight cold last night. Could you give him warm water today?");
  await say(kids[0], teacher, "Of course. I'll keep him indoors for the first hour too.");
  await say(kids[0], teacher, "He's bright and cheerful, and finished his snack.");
  await say(kids[0], parent(kids[0]), "Thank you so much, that's a relief!");
  await say(kids[4], parent(kids[4]), "Grandmother will pick up today at 12:30.");
}

/** One family per household: the first two children share theirs. */
async function families(kids) {
  const svc = require("../services/familyService");
  for (const home of [kids.slice(0, 2), ...kids.slice(2).map(k => [k])]) {
    const [s] = home;
    await svc.create({
      guardian1Name: s.fatherName, guardian2Name: s.motherName, primaryContact: s.motherWhatsApp, alternateContact: s.fatherWhatsApp,
      email: s.motherEmail, studentIds: home.map(k => k.studentId),
    }, { schoolId: SCHOOL_ID, actorUserId: "ls-reception" });
  }
}

async function parentMeeting(kids) {
  const svc = require("../services/ptmService");
  const ptm = await svc.createPtm({
    title: "Term 2 parent meeting", description: "Ten minutes with your child's teacher.", meetingDate: shift(9),
    startTime: "10:00", endTime: "12:00", venue: "Classrooms", teacherIds: ["ls-teacher"], status: "published",
  }, { schoolId: SCHOOL_ID, actorUserId: "ls-principal" });
  const ptmId = ptm.id || ptm.ptmId;
  await svc.generateSlots({ ptmId, teacherId: "ls-teacher", teacherName: "Neha Kulkarni", startTime: "10:00", endTime: "12:00", durationMinutes: 10 });
  const slots = (await svc.getSlotsForPtm(ptmId)).sort((a, b) => a.startTime.localeCompare(b.startTime));
  for (const [i, s] of kids.slice(2, 7).entries()) {
    await svc.bookSlot({ ptmId, slotId: slots[i * 2].id || slots[i * 2].slotId, studentId: s.studentId, parentId: `ls-family-${s.studentId}` });
  }
}

async function store() {
  const svc = require("../services/inventoryService");
  const ctx = { actor: { id: "ls-principal", name: "Farida Contractor" } };
  const items = [
    ["Crayons, 12 colours", "art", "box", 34, 10], ["A4 drawing paper", "stationery", "ream", 4, 6], ["Hand wash", "cleaning", "bottle", 11, 5],
    ["Picture story books", "books", "pcs", 48, 0], ["First aid refill", "medical", "set", 2, 2],
  ];
  for (const [name, category, unit, qty, reorderLevel] of items) await svc.createItem(SCHOOL_ID, { name, category, unit, qty, reorderLevel, location: "Store room" }, ctx);
  for (const [size, qty] of [["Age 2-3", 14], ["Age 3-4", 9], ["Age 4-5", 6]]) {
    await svc.createItem(SCHOOL_ID, { name: `School T-shirt ${size}`, category: "uniform", unit: "pcs", qty, reorderLevel: 4, forSale: true, price: 350, storeGroup: "School T-shirt", variantLabel: size }, ctx);
  }
  await svc.createItem(SCHOOL_ID, { name: "School bag", category: "kits", unit: "pcs", qty: 12, reorderLevel: 3, forSale: true, price: 550, storeGroup: "School bag" }, ctx);
  for (const [name, tag, category, quantity, location, condition] of [
    ["Classroom tables", "FUR-01", "furniture", 9, "All rooms", "good"], ["Garden slide", "OUT-01", "outdoor", 1, "Garden", "good"], ["Projector", "ELE-01", "electronics", 1, "School hall", "needs_repair"],
  ]) await svc.createAsset(SCHOOL_ID, { name, tag, category, quantity, location, condition }, ctx);
}

/** The staff register for the last ten days, one person away each day. */
async function staffRegister(staff) {
  const svc = require("../services/staffAttendanceService");
  const now = new Date().toISOString();
  for (let back = 10; back >= 0; back--) {
    const date = shift(-back);
    if (isSunday(date)) continue;
    for (const [i, p] of staff.entries()) {
      if ((i + back) % staff.length === 3) continue;
      const ctx = { staffId: p, date, schoolId: SCHOOL_ID, tenantId: SCHOOL_ID, centerId: CENTER_ID, actorUserId: "ls-principal" };
      const inAt = at(date, `08:${String(5 + i * 3).padStart(2, "0")}`), outAt = at(date, `17:${String(2 + i * 4).padStart(2, "0")}`);
      if (inAt < now)  await svc.checkIn({ ...ctx, checkInISO: inAt });
      if (outAt < now) await svc.checkOut({ ...ctx, checkOutISO: outAt });
    }
  }
}

async function school() {
  const settings = require("../services/settingsService");
  await db.collection("tenants").doc(SCHOOL_ID).set({
    tenantId: SCHOOL_ID, schoolName: NAME, slug: SCHOOL_ID, status: "active",
    // No plan version: every module is open, so any of them can be shown.
    subscriptionPlan: "enterprise", planVersion: null, isDemo: true,
    branches: [{ branchId: CENTER_ID, centerId: CENTER_ID, name: "Main Centre" }],
    city: "Navi Mumbai", country: "India", timezone: "Asia/Kolkata", currency: "INR",
    contactEmail: "hello@littlestars.demo", contactPhone: "1000010000", createdAt: new Date().toISOString(),
  });
  await require("../services/roleService").seedDefaultRoles(SCHOOL_ID);
  await settings.saveSection(SCHOOL_ID, "school", { name: NAME, address: "12 Garden Lane, Navi Mumbai", phone: "1000010000", email: "hello@littlestars.demo" }, { schoolId: SCHOOL_ID, actorUserId: "ls-owner" });
}

async function logins() {
  const terms = require("../services/policyAcceptanceService");
  for (const u of LOGINS) {
    const { name } = (await db.collection("users").doc(u.uid).get()).data() || {};
    const patch = { email: u.email, displayName: name || u.uid, emailVerified: true };
    try { await auth.getUser(u.uid); await auth.updateUser(u.uid, patch); }
    catch { await auth.createUser({ uid: u.uid, password: PASSWORD, ...patch }); }
    // Made-up people, so a demo opens on the dashboard instead of the terms page.
    await terms.recordAcceptance({ userId: u.uid, email: u.email, role: u.role, schoolId: SCHOOL_ID }, { userAgent: "seedDemoSchool" });
  }
}

async function main() {
  const collections = await db.listCollections();
  await clear(collections);
  const rows = await copySchool(collections);
  const kids = addParents(rows);
  syncNames(rows, kids);
  await commit(rows);
  await school();
  await logins();
  await commit(attendance(kids));
  const money = await fees();
  const drawn = await moments(kids);
  await noticesAndEvents();
  await menus();
  await chats(kids);
  await families(kids);
  await parentMeeting(kids);
  await store();
  await staffRegister(rows.filter(([c]) => c === "staff").map(([, id]) => id));

  console.log(`\n⭐ ${NAME} is ready (school id: ${SCHOOL_ID})`);
  console.log(`   ${kids.length} children, ${money.raised} bills, ${money.paid} payments, ${drawn} journal entries`);
  console.log(`\n   Logins (password ${PASSWORD}, this computer only):`);
  for (const u of LOGINS) console.log(`   ${u.role.padEnd(13)} ${u.email}`);
}

main().then(() => process.exit(0)).catch(err => { console.error("\n❌ Demo school failed:\n", err); process.exit(1); });
