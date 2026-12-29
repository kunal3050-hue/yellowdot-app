/**
 * visitorService.js — Visitor Management: the gate log for everyone who is
 * not a parent collecting a child (vendors, inspectors, prospective parents,
 * service people, deliveries, guests).
 * ─────────────────────────────────────────────────────────────────────
 * Parents at the gate stay on parentAttendance / Gate Register. This is the
 * front desk's book of other people on the premises: who is here now, who is
 * expected, and who came and went.
 *
 * A visit moves one way only:
 *
 *   expected ──sign in──▶ on_site ──sign out──▶ signed_out
 *      │
 *      └──cancel──▶ cancelled
 *
 * A walk-in is created straight into on_site. A booking is created as
 * expected for a day (and optionally a time) and signed in when they arrive.
 * Signed-out and cancelled visits are a record of what happened and are not
 * edited or deleted. A booking whose day has passed stays "expected" here; the
 * pages show it as "did not come", and it can still be signed in or moved to
 * another day.
 *
 * Every change reads and writes in one transaction, so two people at the desk
 * cannot both sign a booking in, or give out one badge twice.
 *
 * Leaving the building and what came of the visit are kept apart. The desk
 * signs a visitor out as they leave, so "on site" is always true to life. If
 * the visitor is a type in REMARKS_NEEDED and came to see someone, the visit
 * then waits (remarksState "pending") for that person's remarks, which close
 * it. The host may also write them while the visitor is still here, or for a
 * type that does not need them. Leaders can close a pending visit for a host
 * who cannot. Remarks are written once.
 *
 * Collection
 *   visitorLog/{id}
 *     schoolId, centerId, status, name, phone, company, visitorType, purpose,
 *     hostUserId, hostName, partySize (1–20), badgeNumber, vehicleNumber, notes,
 *     expectedDate ("YYYY-MM-DD", "" for a walk-in), expectedTime ("HH:mm" or ""),
 *     day — the school day the visit belongs to: the booked day, or the day
 *           they were actually signed in,
 *     signedInAt/By/ByName, signedOutAt/By/ByName, cancelledAt/By/ByName,
 *     remarksState ("" | "pending" | "closed"), remarks, remarksAt/By/ByName,
 *     remarksRemindedAt (visitorRemarksReminders.js),
 *     createdAt, createdBy, createdByName, updatedAt, updatedBy
 *
 * Only "==" queries are used, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");

const col = () => db.collection("visitorLog");
const nowISO = () => new Date().toISOString();

const STATUSES = ["expected", "on_site", "signed_out", "cancelled"];
const TYPES = ["vendor", "inspector", "prospective_parent", "service", "delivery", "guest", "other"];
const REMARKS_NEEDED = ["prospective_parent", "inspector", "vendor"];
const LEADERS = ["admin", "center_owner", "center_admin", "developer", "super_admin"];
const MAX_REMARKS = 500;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_RANGE_DAYS = 31;
const MAX_PARTY = 20;
const MAX_FOUND = 3;     // people offered for one phone number
const MISSED_DAYS = 7;   // how long a booking nobody came for stays in view

class VisitorError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "VisitorError";
    this.status = status;
    this.code = code;
  }
}

const text = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

/** Digits with an optional leading +, 7 to 15 digits long. "" when absent. */
function cleanPhone(v) {
  const raw = text(v, 24);
  if (!raw) return "";
  const phone = raw.replace(/[\s()-]/g, "");
  if (!/^\+?\d{7,15}$/.test(phone)) throw new VisitorError("Give a phone number of 7 to 15 digits.", 400, "BAD_PHONE");
  return phone;
}

function isRealDate(s) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const shape = (id, d) => ({
  id,
  status: d.status || "expected",
  name: d.name || "", phone: d.phone || "", company: d.company || "",
  visitorType: d.visitorType || "other", purpose: d.purpose || "",
  hostUserId: d.hostUserId || "", hostName: d.hostName || "",
  partySize: d.partySize || 1, badgeNumber: d.badgeNumber || "",
  vehicleNumber: d.vehicleNumber || "", notes: d.notes || "",
  expectedDate: d.expectedDate || "", expectedTime: d.expectedTime || "",
  day: d.day || "",
  signedInAt: d.signedInAt || "", signedInByName: d.signedInByName || "",
  signedOutAt: d.signedOutAt || "", signedOutByName: d.signedOutByName || "",
  cancelledAt: d.cancelledAt || "", cancelledByName: d.cancelledByName || "",
  remarksState: d.remarksState || "", remarks: d.remarks || "",
  remarksAt: d.remarksAt || "", remarksByName: d.remarksByName || "",
  createdAt: d.createdAt || "", createdByName: d.createdByName || "",
  updatedAt: d.updatedAt || "",
});

// ── Hosts ────────────────────────────────────────────────────────────

const isActiveStaff = u =>
  !!u.role && u.role !== "parent" && u.role !== "unknown" && (u.status || "active") === "active";

/** Active staff logins of a school, for "who are they here to see?". */
async function listHosts(schoolId) {
  const snap = await db.collection("users").where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(u => !u.aliasOf && isActiveStaff(u) && u.name)
    .map(u => ({ userId: u.id, name: u.name, role: u.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A host must be an active staff login of this school; "" means nobody in particular. */
async function resolveHost(hostUserId, schoolId) {
  const id = text(hostUserId, 128);
  if (!id) return { hostUserId: "", hostName: "" };
  const snap = await db.collection("users").doc(id).get();
  const u = snap.exists ? snap.data() : null;
  if (!u || u.aliasOf || u.schoolId !== schoolId || !isActiveStaff(u)) {
    throw new VisitorError("Choose a member of staff from this school.", 400, "BAD_HOST");
  }
  return { hostUserId: id, hostName: u.name || "" };
}

// ── Reading ──────────────────────────────────────────────────────────

const daysBefore = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

/** Every school day from `from` to `to`, inclusive. */
function daysBetween(from, to) {
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86400000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/**
 * Visits whose day falls in [from, to] (default: today), plus everyone still
 * on site whatever day they came in, when the range reaches today: someone
 * signed in yesterday and never signed out is still in the building as far
 * as the log knows, and the desk needs to see them.
 */
async function list(schoolId, { from, to } = {}) {
  const today = schoolToday();
  const start = from || today;
  const end = to || start;
  if (!isRealDate(start) || !isRealDate(end)) throw new VisitorError("Choose valid dates.", 400, "BAD_DATE");
  if (end < start) throw new VisitorError("The end date must not be before the start date.", 400, "BAD_DATE");
  const days = daysBetween(start, end);
  if (days.length > MAX_RANGE_DAYS) {
    throw new VisitorError(`Choose at most ${MAX_RANGE_DAYS} days at a time.`, 400, "RANGE_TOO_LONG");
  }

  const queries = days.map(day => col().where("schoolId", "==", schoolId).where("day", "==", day).get());
  if (start <= today && today <= end) {
    queries.push(col().where("schoolId", "==", schoolId).where("status", "==", "on_site").get());
  }
  const byId = new Map();
  for (const snap of await Promise.all(queries)) {
    for (const d of snap.docs) byId.set(d.id, shape(d.id, d.data()));
  }
  const when = v => v.signedInAt || `${v.day}T${v.expectedTime || "00:00"}`;
  const visits = [...byId.values()].sort((a, b) => when(b).localeCompare(when(a)));
  return { visits, from: start, to: end, today };
}

/**
 * What the desk works from: everyone on site whatever day they came in, every
 * booking from today on however far ahead, the bookings nobody came for in the
 * last MISSED_DAYS, and the visits waiting for remarks.
 */
async function board(schoolId) {
  const today = schoolToday();
  const since = daysBefore(today, MISSED_DAYS);
  const withStatus = status => col().where("schoolId", "==", schoolId).where("status", "==", status).get();
  const [here, booked, pending] = await Promise.all([withStatus("on_site"), withStatus("expected"), listPending(schoolId)]);
  const visits = [...here.docs, ...booked.docs.filter(d => (d.data().expectedDate || "") >= since)].map(d => shape(d.id, d.data()));
  return { visits, pending, today };
}

/**
 * Who has come before with this phone number, newest first: one entry per
 * name, since people from one company may share a number. The number may have
 * been saved with or without 0 or 91 in front. Under ten digits finds nobody.
 */
async function findByPhone(schoolId, phone) {
  const key = String(phone || "").replace(/\D/g, "").slice(-10);
  if (key.length < 10) return [];
  const snaps = await Promise.all([key, `0${key}`, `91${key}`, `+91${key}`]
    .map(p => col().where("schoolId", "==", schoolId).where("phone", "==", p).get()));
  const visits = snaps.flatMap(s => s.docs.map(d => shape(d.id, d.data())))
    .filter(v => v.status !== "cancelled")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const byName = new Map();
  for (const v of visits) {
    const who = v.name.toLowerCase();
    if (!byName.has(who)) byName.set(who, { name: v.name, visitorType: v.visitorType, company: "", vehicleNumber: "", lastDay: "", here: false });
    const p = byName.get(who);
    p.company = p.company || v.company;
    p.vehicleNumber = p.vehicleNumber || v.vehicleNumber;
    if (v.signedInAt && v.day > p.lastDay) p.lastDay = v.day;
    if (v.status === "on_site") p.here = true;
  }
  return [...byName.values()].slice(0, MAX_FOUND);
}

const byNewest = (a, b) => (b.signedInAt || "").localeCompare(a.signedInAt || "");

/** Every visit still waiting for remarks, whatever day it was. */
async function listPending(schoolId) {
  const snap = await col().where("schoolId", "==", schoolId).where("remarksState", "==", "pending").get();
  return snap.docs.map(d => shape(d.id, d.data())).sort(byNewest);
}

/** One host's own open visits: who is here for them now, and whose remarks they owe. */
async function listForHost(schoolId, hostUserId) {
  const mine = () => col().where("schoolId", "==", schoolId).where("hostUserId", "==", hostUserId);
  const snaps = await Promise.all([
    mine().where("status", "==", "on_site").get(),
    mine().where("remarksState", "==", "pending").get(),
  ]);
  return snaps.flatMap(s => s.docs.map(d => shape(d.id, d.data()))).sort(byNewest);
}

async function owned(id, schoolId, read = ref => ref.get()) {
  if (!id || typeof id !== "string") return null;
  const snap = await read(col().doc(id));
  return snap.exists && snap.data().schoolId === schoolId ? snap : null;
}

async function requireOwned(id, schoolId, read) {
  const snap = await owned(id, schoolId, read);
  // 404 for another school's visit too, so an id never confirms it exists.
  if (!snap) throw new VisitorError("Visit not found.", 404, "NOT_FOUND");
  return snap;
}

// ── Validation ───────────────────────────────────────────────────────

/**
 * The details staff can type, for a new visit or an edit of an open one.
 * `keepHost` is the visit's current host: left as it is when unchanged, so a
 * host who has since left the school does not block editing anything else.
 */
async function cleanDetails(input, schoolId, keepHost = null) {
  const name = text(input.name, 80);
  if (!name) throw new VisitorError("Give the visitor's name.", 400, "NO_NAME");
  const visitorType = TYPES.includes(input.visitorType) ? input.visitorType : null;
  if (!visitorType) throw new VisitorError("Choose what kind of visitor this is.", 400, "BAD_TYPE");
  const purpose = text(input.purpose, 200);
  if (!purpose) throw new VisitorError("Say what the visit is for.", 400, "NO_PURPOSE");

  const partySize = input.partySize === undefined || input.partySize === "" ? 1 : Number(input.partySize);
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > MAX_PARTY) {
    throw new VisitorError(`The number of people must be from 1 to ${MAX_PARTY}.`, 400, "BAD_PARTY");
  }
  return {
    name, visitorType, purpose, partySize,
    phone: cleanPhone(input.phone),
    company: text(input.company, 80),
    vehicleNumber: text(input.vehicleNumber, 20).toUpperCase(),
    notes: text(input.notes, 300),
    ...(keepHost && (input.hostUserId || "") === keepHost.hostUserId
      ? keepHost
      : await resolveHost(input.hostUserId, schoolId)),
  };
}

function cleanBooking(input, today) {
  const expectedDate = text(input.expectedDate, 10);
  const expectedTime = text(input.expectedTime, 5);
  if (!isRealDate(expectedDate)) throw new VisitorError("Choose the day they are expected.", 400, "BAD_DATE");
  if (expectedDate < today) throw new VisitorError("A visit cannot be booked for a day that has passed.", 400, "PAST_DATE");
  if (expectedTime && !TIME_RE.test(expectedTime)) throw new VisitorError("Choose a valid time, or leave it blank.", 400, "BAD_TIME");
  return { expectedDate, expectedTime };
}

/** A badge is handed back at sign-out, so two people on site cannot hold the same one. */
async function checkBadge(tx, schoolId, badgeNumber, selfId) {
  if (!badgeNumber) return;
  const snap = await tx.get(col().where("schoolId", "==", schoolId).where("status", "==", "on_site"));
  const holder = snap.docs.find(d => d.id !== selfId && (d.data().badgeNumber || "").toUpperCase() === badgeNumber);
  if (holder) {
    throw new VisitorError(`Badge ${badgeNumber} is with ${holder.data().name}, who has not signed out.`, 409, "BADGE_IN_USE");
  }
}

const cleanBadge = v => text(v, 12).toUpperCase();

function requirePhone(phone) {
  if (!phone) throw new VisitorError("A phone number is needed to sign a visitor in.", 400, "NO_PHONE");
}

/**
 * Change one visit: `patchOf(before, tx)` checks it and returns what to write.
 * It can run again if someone else changes the visit meanwhile, and then sees
 * their change.
 */
async function change(id, { schoolId, actor }, patchOf) {
  return db.runTransaction(async tx => {
    const before = (await requireOwned(id, schoolId, ref => tx.get(ref))).data();
    const patch = { ...await patchOf(before, tx), updatedAt: nowISO(), updatedBy: actor.id };
    tx.update(col().doc(id), patch);
    return shape(id, { ...before, ...patch });
  });
}

const actorFields = (prefix, actor) => ({
  [`${prefix}At`]: nowISO(), [`${prefix}By`]: actor.id, [`${prefix}ByName`]: actor.name,
});

// ── Writing ──────────────────────────────────────────────────────────

/**
 * mode "walk_in": someone at the desk now; signed in straight away.
 * mode "book":    someone expected on a day; signed in when they arrive.
 * `actor` is { id, name }. Returns the visit, and `arrived` when the host
 * should be told.
 */
async function create(input, { schoolId, centerId = "", actor }) {
  const today = schoolToday();
  const mode = input.mode === "book" ? "book" : "walk_in";
  const details = await cleanDetails(input, schoolId);
  const now = nowISO();
  let doc;
  let badgeNumber = "";

  if (mode === "book") {
    const booking = cleanBooking(input, today);
    doc = { ...details, ...booking, day: booking.expectedDate, status: "expected", badgeNumber: "" };
  } else {
    requirePhone(details.phone);
    badgeNumber = cleanBadge(input.badgeNumber);
    doc = {
      ...details, expectedDate: "", expectedTime: "", day: today, status: "on_site", badgeNumber,
      ...actorFields("signedIn", actor),
    };
  }

  const full = {
    ...doc, schoolId, centerId: centerId || "",
    createdAt: now, createdBy: actor.id, createdByName: actor.name, updatedAt: now, updatedBy: actor.id,
  };
  const ref = col().doc();
  await db.runTransaction(async tx => {
    await checkBadge(tx, schoolId, badgeNumber);
    tx.set(ref, full);
  });
  return { visit: shape(ref.id, full), arrived: full.status === "on_site" };
}

/** Change the details of a visit that is still open (expected or on site). */
async function update(id, input, { schoolId, actor }) {
  return change(id, { schoolId, actor }, async (before, tx) => {
    if (!["expected", "on_site"].includes(before.status)) {
      throw new VisitorError("A finished visit is part of the log and cannot be changed.", 409, "CLOSED");
    }
    const keepHost = { hostUserId: before.hostUserId || "", hostName: before.hostName || "" };
    const details = await cleanDetails({ ...before, ...input }, schoolId, keepHost);
    if (before.status === "expected") {
      const booking = cleanBooking({ ...before, ...input }, schoolToday());
      return { ...details, ...booking, day: booking.expectedDate };
    }
    requirePhone(details.phone);
    const badgeNumber = cleanBadge(input.badgeNumber !== undefined ? input.badgeNumber : before.badgeNumber);
    await checkBadge(tx, schoolId, badgeNumber, id);
    return { ...details, badgeNumber };
  });
}

/** An expected visitor has arrived. Phone and badge may be given at the desk. */
async function signIn(id, input, { schoolId, actor }) {
  return change(id, { schoolId, actor }, async (before, tx) => {
    if (before.status !== "expected") {
      const why = { on_site: "is already signed in", signed_out: "has already been and gone", cancelled: "was cancelled" };
      throw new VisitorError(`This visit ${why[before.status] || "cannot be signed in"}.`, 409, "BAD_STATE");
    }
    const phone = input.phone !== undefined && input.phone !== "" ? cleanPhone(input.phone) : before.phone || "";
    requirePhone(phone);
    const badgeNumber = cleanBadge(input.badgeNumber);
    await checkBadge(tx, schoolId, badgeNumber, id);

    const partySize = input.partySize === undefined || input.partySize === "" ? before.partySize || 1 : Number(input.partySize);
    if (!Number.isInteger(partySize) || partySize < 1 || partySize > MAX_PARTY) {
      throw new VisitorError(`The number of people must be from 1 to ${MAX_PARTY}.`, 400, "BAD_PARTY");
    }
    return {
      status: "on_site", phone, badgeNumber, partySize,
      // A booking signed in on another day belongs to the day they really came.
      day: schoolToday(),
      ...actorFields("signedIn", actor),
    };
  });
}

const needsRemarks = v => !!v.hostUserId && REMARKS_NEEDED.includes(v.visitorType);

async function signOut(id, { schoolId, actor }) {
  return change(id, { schoolId, actor }, before => {
    if (before.status !== "on_site") {
      throw new VisitorError("Only a visitor who is on site can be signed out.", 409, "BAD_STATE");
    }
    return {
      status: "signed_out", ...actorFields("signedOut", actor),
      ...(!before.remarksAt && needsRemarks(before) ? { remarksState: "pending" } : {}),
    };
  });
}

// ── Remarks ──────────────────────────────────────────────────────────

/** May this person (`{ id, role }`) write the remarks on this visit now? */
function canRemark(visit, { id, role }) {
  if (visit.remarksAt || !["on_site", "signed_out"].includes(visit.status)) return false;
  if (visit.hostUserId && visit.hostUserId === id) return true;
  return visit.remarksState === "pending" && LEADERS.includes(role);
}

/** What came of the visit, in the host's words. This closes it. */
async function addRemarks(id, input, { schoolId, actor }) {
  const remarks = typeof input.remarks === "string" ? input.remarks.trim() : "";
  return change(id, { schoolId, actor }, before => {
    if (!canRemark(before, actor)) {
      if (before.remarksAt) throw new VisitorError("Remarks have already been added to this visit.", 409, "HAS_REMARKS");
      throw new VisitorError("Only the person they came to see, or a school leader once the visitor has left, can add remarks.", 403, "NOT_HOST");
    }
    if (!remarks) throw new VisitorError("Write what came of the visit.", 400, "NO_REMARKS");
    if (remarks.length > MAX_REMARKS) throw new VisitorError(`Keep the remarks to ${MAX_REMARKS} characters.`, 400, "REMARKS_TOO_LONG");
    return { remarks, remarksState: "closed", ...actorFields("remarks", actor) };
  });
}

async function cancel(id, { schoolId, actor }) {
  return change(id, { schoolId, actor }, before => {
    if (before.status !== "expected") {
      throw new VisitorError("Only a visit that has not started can be cancelled.", 409, "BAD_STATE");
    }
    return { status: "cancelled", ...actorFields("cancelled", actor) };
  });
}

module.exports = {
  STATUSES, TYPES, REMARKS_NEEDED, MAX_RANGE_DAYS, MAX_PARTY, MAX_REMARKS, VisitorError,
  listHosts, list, board, findByPhone, listPending, listForHost, canRemark, addRemarks, create, update, signIn, signOut, cancel,
};
