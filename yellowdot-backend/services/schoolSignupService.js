/**
 * schoolSignupService.js — a link a new preschool fills in to join
 * ─────────────────────────────────────────────────────────────────────
 * An operator makes a link carrying the trial they agreed with the school
 * (package, dates, price). The school opens it without signing in and fills in
 * its details. Nothing is created until the operator approves: approving is
 * what makes the school, its roles, its profile and the owner's login.
 *
 * schoolSignups/{token}: the id is the secret in the link.
 *   status      open → submitted → approved, or changes (sent back) / cancelled
 *   whatsapp    the school's number, digits with country code; opens the chat the link goes to
 *   offer       { plan, startsOn, endsOn, price, priceBasis: month|total, payNote }
 *   details     { schoolName, email, phone, address, logoUrl, logoPath }
 *   schoolId    set when approval starts, so a failed approval resumes on the
 *               same school instead of making a second one
 *
 * The trial price is a record of what was agreed. Nothing here collects money.
 * firestore.rules has no rule for the collection, so browsers are refused.
 */
const crypto = require("node:crypto");
const { db, auth }  = require("../firebaseAdmin");
const tenantSvc     = require("./tenantService");
const userSvc       = require("./userService");
const roleSvc       = require("./roleService");
const settingsSvc   = require("./settingsService");
const packages      = require("./packageService");
const images        = require("./publicImageStore");
const { normalisePhone } = require("./parentMessageService");
const { PLAN_ORDER, planById } = require("../platform/features/plans");
const { schoolToday } = require("../utils/schoolDate");

const LINK_DAYS  = 30;
const STUCK_MS   = 2 * 60 * 1000;
const PRICE_BASES = ["month", "total"];
const col = () => db.collection("schoolSignups");
const now = () => new Date().toISOString();

class SignupError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "SignupError"; this.status = status; this.code = code;
  }
}

// ── Checking what was typed ──────────────────────────────────────────

const clip = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function isDay(v) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v || "")) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function cleanOffer(o = {}) {
  if (!PLAN_ORDER.includes(o.plan) || o.plan === "trial") throw new SignupError("Choose a package.");
  if (!isDay(o.startsOn) || !isDay(o.endsOn)) throw new SignupError("Set the first and last day of the trial.");
  if (o.endsOn <= o.startsOn) throw new SignupError("The trial must end after it starts.");
  if (o.endsOn < schoolToday()) throw new SignupError("The trial's last day has already passed.");
  if (!Number.isInteger(o.price) || o.price < 0 || o.price > 10_000_000) throw new SignupError("The price must be a whole number of rupees.");
  if (!PRICE_BASES.includes(o.priceBasis)) throw new SignupError("Say whether the price is per month or for the whole trial.");
  return { plan: o.plan, startsOn: o.startsOn, endsOn: o.endsOn, price: o.price, priceBasis: o.priceBasis, payNote: clip(o.payNote, 500) };
}

/** The four things a school is asked for. The email is also the owner's Google sign-in. */
function cleanDetails(d = {}) {
  const out = {
    schoolName: clip(d.schoolName, 100),
    email:      clip(d.email, 120).toLowerCase(),
    phone:      clip(d.phone, 20),
    address:    clip(d.address, 400),
  };
  const need = { schoolName: "your preschool's name", email: "your email", phone: "your contact number", address: "the address" };
  for (const [key, words] of Object.entries(need)) if (!out[key]) throw new SignupError(`Please fill in ${words}.`);
  const digits = out.phone.replace(/\D/g, "").length;
  if (digits < 8 || digits > 15) throw new SignupError("Please check the contact number.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new SignupError("Please check the email address.");
  return out;
}

/** A new logo as an image, or null when none was sent. */
function cleanLogo(value) {
  if (!value) return null;
  const image = images.readDataUrl(value);
  if (!image) throw new SignupError("The logo must be a PNG or JPG picture.");
  if (image.buffer.length > images.MAX_BYTES) throw new SignupError("The logo is too large. Please choose a smaller picture.");
  return image;
}

const dropLogo = path => path && images.remove(path).catch(e => console.error("[school-signup] logo not removed:", e?.message));

/** Details sent on the first, longer form, read as today's four fields. */
function asDetails(d) {
  if (!d?.ownerEmail) return d;
  return { schoolName: d.schoolName, email: d.ownerEmail, phone: d.phone, address: [d.address, d.city, d.pincode].filter(Boolean).join(", "), ownerName: d.ownerName };
}

/**
 * The owner's email must be free: a login belongs to one school, and giving a
 * parent of another school a staff login would cut them off from their child.
 * `schoolId` is set when resuming, so the owner made last time is not a clash.
 */
async function assertOwnerEmailFree(email, schoolId = "") {
  const taken = () => new SignupError("This email is already used in KUE BOXS Care. Please give a different Google email.", 409, "EMAIL_TAKEN");
  const mine = schoolId ? (await userSvc.getAll({ schoolId })).find(u => u.email === email) : null;
  try { await userSvc.assertEmailNotTaken(email, { excludeUserId: mine?.userId || null }); }
  catch (e) { if (e.code === "DUPLICATE") throw taken(); throw e; }
  const kids = await Promise.all(["fatherEmail", "motherEmail"].map(f => db.collection("students").where(f, "==", email).limit(1).get()));
  if (kids.some(s => !s.empty)) throw taken();
}

// ── The school's side ────────────────────────────────────────────────

const expired = s => ["open", "changes"].includes(s.status) && s.expiresAt < now();

async function load(token) {
  const snap = /^[A-Za-z0-9_-]{32}$/.test(token || "") ? await col().doc(token).get() : null;
  if (!snap?.exists) throw new SignupError("This link is not valid. Please ask for a new one.", 404, "NOT_FOUND");
  const s = snap.data();
  return { ...s, details: asDetails(s.details), id: token };
}

function offerForSchool({ plan, payNote, ...rest }) {
  const p = planById(plan);
  return { ...rest, payNote, packageName: p?.label || plan, studentsIncluded: p?.students || 0 };
}

/** What the page behind the link may show. No ids, no operator, no history. */
async function publicView(token) {
  const s = await load(token);
  await packages.refresh();
  if (s.status === "cancelled" || expired(s)) return { status: "closed" };
  const { logoPath, ...shown } = s.details || {};
  return {
    status: s.status,
    schoolName: s.details?.schoolName || s.schoolName,
    offer: offerForSchool(s.offer),
    ...(s.status === "changes" ? { note: s.note || "", details: shown } : {}),
    ...(s.status === "approved" ? { ownerEmail: s.details.email } : {}),
  };
}

async function submit(token, body) {
  const s = await load(token);
  if (s.status === "cancelled" || expired(s)) throw new SignupError("This link is closed. Please ask for a new one.", 410, "CLOSED");
  if (body?.agree !== true) throw new SignupError("Please tick the box to agree to the trial.");
  const details = cleanDetails(body);
  const newLogo = cleanLogo(body.logo);
  await assertOwnerEmailFree(details.email);

  // Sent back for changes: the logo from last time stays unless replaced or removed.
  const { logoUrl = "", logoPath = "" } = s.details || {};
  const saved = newLogo ? await images.save("school-logos", newLogo) : null;
  if (saved) Object.assign(details, { logoUrl: saved.url, logoPath: saved.path });
  else if (!body.removeLogo) Object.assign(details, { logoUrl, logoPath });
  // Checked again as it is written: two people may have the link open.
  await db.runTransaction(async tx => {
    const ref = col().doc(token);
    const live = (await tx.get(ref)).data();
    if (!["open", "changes"].includes(live.status)) throw new SignupError("These details have already been sent.", 409, "ALREADY_SENT");
    tx.update(ref, { status: "submitted", details, note: "", agreedAt: now(), submittedAt: now(), updatedAt: now() });
  }).catch(async e => { await dropLogo(saved?.path); throw e; });
  if (logoPath && logoPath !== details.logoPath) await dropLogo(logoPath);
  return { ...s, status: "submitted", details };
}

// ── The operator's side ──────────────────────────────────────────────

const forOperator = s => ({ ...s, expired: expired(s), packageName: planById(s.offer.plan)?.label || s.offer.plan });

async function list() {
  await packages.refresh();
  const snap = await col().orderBy("createdAt", "desc").get();
  return snap.docs.map(d => forOperator({ ...d.data(), details: asDetails(d.data().details), id: d.id }));
}

async function create({ schoolName, whatsapp, offer } = {}, actor) {
  const name = clip(schoolName, 100);
  if (!name) throw new SignupError("Type the school's name.");
  const number = normalisePhone(whatsapp);
  if (!number) throw new SignupError("Type the school's 10-digit WhatsApp number. For a number outside India, start with + and the country code.");
  const id  = crypto.randomBytes(24).toString("base64url");
  const doc = {
    schoolName: name, whatsapp: number, offer: cleanOffer(offer), status: "open", details: null, note: "", schoolId: "",
    createdAt: now(), updatedAt: now(), createdBy: actor,
    expiresAt: new Date(Date.now() + LINK_DAYS * 86400000).toISOString(),
  };
  await col().doc(id).set(doc);
  await packages.refresh();
  return forOperator({ ...doc, id });
}

/** Move a sign-up on, only from the states that allow it. */
async function move(id, from, patch) {
  await db.runTransaction(async tx => {
    const ref  = col().doc(id);
    const live = (await tx.get(ref)).data();
    // A school already made by a half-finished approval must be finished, not dropped.
    if (!from.includes(live.status) || live.approvingAt || live.schoolId) {
      throw new SignupError("This sign-up has already moved on. Refresh the page.", 409, "WRONG_STATE");
    }
    tx.update(ref, { ...patch, updatedAt: now() });
  });
  return forOperator(await load(id));
}

async function askForChanges(id, note) {
  await load(id);
  const words = clip(note, 500);
  if (!words) throw new SignupError("Say what the school should change.");
  return move(id, ["submitted"], { status: "changes", note: words, expiresAt: new Date(Date.now() + LINK_DAYS * 86400000).toISOString() });
}

async function cancel(id) {
  const logoPath = (await load(id)).details?.logoPath;
  const patch = logoPath ? { "details.logoUrl": "", "details.logoPath": "" } : {};
  const done = await move(id, ["open", "changes", "submitted"], { status: "cancelled", ...patch });
  await dropLogo(logoPath);
  return done;
}

/** An unused school id: sunrise-kids, then sunrise-kids-2… */
async function freeSchoolId({ schoolName }) {
  const base = tenantSvc.slugify(schoolName) || "school";
  const tries = [base, ...Array.from({ length: 50 }, (_, i) => `${base}-${i + 2}`)];
  for (const id of tries) if (!(await tenantSvc.getById(id)) && !(await tenantSvc.getBySlug(id))) return id;
  throw new SignupError("Could not find a free ID for this school.", 409);
}

/**
 * The owner signs in with Google; the login holds no password. The form does
 * not ask for a person's name, so the login carries the school's until changed.
 */
async function makeOwner(schoolId, d, actor) {
  const name = d.ownerName || d.schoolName;
  let login;
  try { login = await auth.getUserByEmail(d.email); }
  catch (e) {
    if (e.code !== "auth/user-not-found") throw e;
    login = await auth.createUser({ email: d.email, displayName: name, emailVerified: false });
  }
  await userSvc.create({ uid: login.uid, name, email: d.email, phone: d.phone, role: "center_owner", schoolId }, actor.actorUserId);
}

/**
 * Make the school. Every step can be repeated, so when one fails the operator
 * presses Approve again and it carries on from there.
 */
async function approve(id, actor) {
  const s = await load(id);
  if (s.status !== "submitted") throw new SignupError("Only details the school has sent can be approved.", 409, "WRONG_STATE");
  const d = s.details;
  if (s.offer.endsOn < schoolToday()) throw new SignupError("This trial's last day has passed. Cancel it and send a new link.", 409);
  await assertOwnerEmailFree(d.email, s.schoolId);
  const candidate = s.schoolId || await freeSchoolId(d);

  const ref = col().doc(id);
  const schoolId = await db.runTransaction(async tx => {
    const live = (await tx.get(ref)).data();
    const busy = live.approvingAt && Date.now() - Date.parse(live.approvingAt) < STUCK_MS;
    if (live.status !== "submitted" || busy) throw new SignupError("This sign-up is already being approved. Refresh the page.", 409, "WRONG_STATE");
    const chosen = live.schoolId || candidate;
    tx.update(ref, { approvingAt: now(), schoolId: chosen });
    return chosen;
  });

  try {
    const { plan, startsOn, endsOn, price, priceBasis } = s.offer;
    const existing = await tenantSvc.getById(schoolId);
    if (existing && existing.signupId !== id) {
      // Someone else took the id in between: forget it, so the next try picks another.
      await ref.update({ schoolId: "" });
      throw new SignupError("Another school was just given the same ID. Press Approve again.", 409);
    }
    if (!existing) {
      await tenantSvc.create({
        schoolName: d.schoolName, tenantId: schoolId, slug: schoolId, subscriptionPlan: plan,
        contactEmail: d.email, contactPhone: d.phone, address: d.address, logo: d.logoUrl || "",
        // The whole of the last day at the school belongs to the trial.
        trialEndsAt: new Date(`${endsOn}T23:59:59+05:30`).toISOString(),
        trialTerms: { startsOn, endsOn, price, priceBasis },
        signupId: id,
      }, actor);
    }
    await roleSvc.seedDefaultRoles(schoolId);
    await settingsSvc.saveSection(schoolId, "school", {
      name: d.schoolName, phone: d.phone, email: d.email, address: d.address, logoUrl: d.logoUrl || "",
    });
    await makeOwner(schoolId, d, actor);
    await ref.update({ status: "approved", approvedAt: now(), approvedBy: actor, approvingAt: "", updatedAt: now() });
  } catch (e) {
    await ref.update({ approvingAt: "" }).catch(() => {});
    if (e.code === "DUPLICATE") throw new SignupError("The owner's email is already used by another login.", 409, "EMAIL_TAKEN");
    throw e;
  }
  return forOperator(await load(id));
}

module.exports = { SignupError, publicView, submit, list, create, askForChanges, cancel, approve };
