/**
 * reelSuggestionService.js — ready-made reel ideas from the school's own photos
 * ─────────────────────────────────────────────────────────────────────
 * Turns Child Journey photos and videos into suggestions an owner can open
 * with one tap: this week, this month, each recent event, each recent
 * festival or holiday.
 *
 * A reel is posted publicly. Schools collect photo consent on the admission
 * form, which the app does not hold, so every child counts as consented
 * unless their parent has said no in the app: on the school's newest
 * published (or closed) photo consent form with a social media / website
 * question, they declined the form or answered no to that question. A photo
 * with any such child in it is held back; so is every staff-only entry, and
 * a photo nobody was tagged in (the app cannot tell who is in it). The page
 * asks the owner to look at every photo before posting.
 *
 * The same rule guards GET /api/reels/media, which streams a journey file to
 * the browser (the canvas cannot draw a Storage URL directly and still record).
 *
 * Only "==" queries, so no composite index is needed.
 */

const { db } = require("../firebaseAdmin");
const store = require("./privateFileStore");
const { schoolToday } = require("../utils/schoolDate");
const { isJourneyMediaUrl } = require("./journeyService");

const MAX_ITEMS = 30;
const MAX_MEDIA_BYTES = 60 * 1024 * 1024;
const SOCIAL_RE = /social\s*media|website|instagram|facebook|online/i;

class SuggestionError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "SuggestionError";
    this.status = status;
    this.code = code;
  }
}

// ── Dates (YYYY-MM-DD strings, school time zone) ────────────────────────────
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayOf = v => (typeof v === "string" ? v.slice(0, 10) : "");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// ── Consent ─────────────────────────────────────────────────────────────────

/**
 * { formFound, cleared: Set<studentId>, declined: Set<studentId> } for public
 * (social media / website) use.
 */
async function publicConsent(schoolId) {
  const snap = await db.collection("consentForms").where("schoolId", "==", schoolId).get();
  const forms = snap.docs
    .map(s => ({ id: s.id, ...s.data() }))
    .filter(f => f.category === "photo" && (f.status === "published" || f.status === "closed"))
    .map(f => ({ ...f, socialQ: (f.questions || []).find(q => q.type === "yes_no" && SOCIAL_RE.test(q.label || "")) }))
    .filter(f => f.socialQ)
    // newest first, so the first answer found for a child is the one that counts
    .sort((a, b) => String(b.publishedAt || b.createdAt || "").localeCompare(String(a.publishedAt || a.createdAt || "")));

  const cleared = new Set();
  const declined = new Set();
  const decided = new Set();
  for (const f of forms) {
    const rs = await db.collection("consentResponses").where("formId", "==", f.id).get();
    for (const s of rs.docs) {
      const r = s.data();
      if (r.schoolId && r.schoolId !== schoolId) continue;
      if (!r.studentId || decided.has(r.studentId)) continue;
      decided.add(r.studentId);
      if (r.decision === "agreed" && r.answers?.[f.socialQ.id] === "yes") cleared.add(r.studentId);
      else declined.add(r.studentId);
    }
  }
  return { formFound: forms.length > 0, cleared, declined };
}

// A short cache: the media route is hit once per photo when a suggestion opens.
const consentCache = new Map();
async function cachedConsent(schoolId) {
  const hit = consentCache.get(schoolId);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = await publicConsent(schoolId);
  consentCache.set(schoolId, { at: Date.now(), value });
  return value;
}

// ── Media pool ──────────────────────────────────────────────────────────────

/**
 * Every photo/video file in the school's Child Journey, once per file (an
 * upload tagged to five children is five entries with one mediaUrl), with the
 * children tagged in it and whether it may go in a public reel.
 */
async function mediaPool(schoolId, consent) {
  const snap = await db.collection("journeyEntries").where("schoolId", "==", schoolId).get();
  const byUrl = new Map();
  for (const s of snap.docs) {
    const e = s.data();
    if ((e.kind !== "photo" && e.kind !== "video") || !isJourneyMediaUrl(e.mediaUrl)) continue;
    let m = byUrl.get(e.mediaUrl);
    if (!m) {
      m = { mediaUrl: e.mediaUrl, thumbnailUrl: e.thumbnailUrl || "", kind: e.kind, date: dayOf(e.date || e.createdAt), durationSec: Number(e.durationSec) || 0, caption: e.caption || "", students: new Set(), staffOnly: false };
      byUrl.set(e.mediaUrl, m);
    }
    if (e.studentId) m.students.add(e.studentId);
    if (e.visibility === "staff_only") m.staffOnly = true;
  }
  const out = [];
  for (const m of byUrl.values()) {
    const usable = !m.staffOnly && m.students.size > 0 && ![...m.students].some(id => consent.declined.has(id));
    out.push({ ...m, usable, childCount: m.students.size });
  }
  return out;
}

const publicItem = m => ({ mediaUrl: m.mediaUrl, kind: m.kind, date: m.date, durationSec: m.durationSec, caption: m.caption });

function pick(pool, from, to) {
  const inRange = pool.filter(m => m.date && m.date >= from && m.date <= to);
  const usable = inRange.filter(m => m.usable)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_ITEMS);
  return { items: usable.map(publicItem), held: inRange.length - inRange.filter(m => m.usable).length };
}

// ── Suggestions ─────────────────────────────────────────────────────────────

const FESTIVE = /diwali|deepavali|holi|christmas|navratri|dussehra|ganesh|eid|onam|pongal|sankranti|lohri|raksha|janmashtami|independence|republic|new year|festival/i;

function lookFor(title) {
  if (/diwali|deepavali/i.test(title)) return "diwali";
  if (/christmas|xmas/i.test(title)) return "christmas";
  if (/graduat|convocation|farewell/i.test(title)) return "graduation";
  if (FESTIVE.test(title) || /annual|sports|carnival|fest/i.test(title)) return "festive";
  return "playful";
}

async function suggestions(schoolId, { today = schoolToday(), schoolName = "" } = {}) {
  const consent = await cachedConsent(schoolId);
  const pool = await mediaPool(schoolId, consent);
  const list = [];
  const add = (s, min) => { if (s.items.length >= min) list.push(s); };

  // This week
  const weekFrom = addDays(today, -6);
  const week = pick(pool, weekFrom, today);
  add({
    id: `week-${today}`, kind: "week", title: "This week at school",
    description: `A peek into our week${schoolName ? ` at ${schoolName}` : ""}: learning, play and lots of smiles!`,
    template: "playful", from: weekFrom, to: today, ...week,
  }, 3);

  // This month
  const monthFrom = `${today.slice(0, 7)}-01`;
  const month = pick(pool, monthFrom, today);
  const monthName = MONTHS[Number(today.slice(5, 7)) - 1];
  if (month.items.length > week.items.length) {
    add({
      id: `month-${today.slice(0, 7)}`, kind: "month", title: `${monthName} at ${schoolName || "our school"}`,
      description: `Our favourite moments from ${monthName}. Thank you, parents, for being part of it!`,
      template: "elegant", from: monthFrom, to: today, ...month,
    }, 6);
  }

  // Recent events: the photos from the event day
  const evSnap = await db.collection("events").where("schoolId", "==", schoolId).get();
  const since = addDays(today, -45);
  evSnap.docs.map(s => s.data())
    .filter(e => e.eventDate && e.eventDate >= since && e.eventDate <= today)
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate))
    .slice(0, 5)
    .forEach(e => {
      const got = pick(pool, e.eventDate, e.eventDate);
      add({
        id: `event-${e.id || e.eventDate}`, kind: "event", title: e.title || "Our event",
        description: `${e.title || "Our event"} was a day to remember! Thank you to every parent who joined us.`,
        template: lookFor(e.title || ""), from: e.eventDate, to: e.eventDate, ...got,
      }, 2);
    });

  // Recent festivals and holidays: celebrations happen in the days before
  const hSnap = await db.collection("holidays").where("schoolId", "==", schoolId).get();
  hSnap.docs.map(s => s.data())
    .filter(h => h.startDate && h.startDate >= since && addDays(h.startDate, -5) <= today)
    .filter(h => FESTIVE.test(`${h.title} ${h.type}`))
    .sort((a, b) => b.startDate.localeCompare(a.startDate))
    .slice(0, 4)
    .forEach(h => {
      const from = addDays(h.startDate, -5);
      const to = h.endDate && h.endDate < today ? h.endDate : (h.startDate < today ? h.startDate : today);
      const got = pick(pool, from, to);
      add({
        id: `holiday-${h.id || h.startDate}`, kind: "festival", title: `${h.title} celebrations`,
        description: `Happy ${h.title} from all of us! Our little ones celebrated with colour, songs and joy.`,
        template: lookFor(h.title || ""), from, to, ...got,
      }, 2);
    });

  // Coming up: a nudge to collect photos for the next festival or event
  const upcoming = [
    ...hSnap.docs.map(s => s.data()).filter(h => FESTIVE.test(`${h.title} ${h.type}`)).map(h => ({ title: h.title, date: h.startDate })),
    ...evSnap.docs.map(s => s.data()).map(e => ({ title: e.title, date: e.eventDate })),
  ].filter(x => x.title && x.date && x.date > today && x.date <= addDays(today, 21))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3);

  const usableCount = pool.filter(m => m.usable).length;
  return {
    consent: {
      // consent comes from the admission form; only an explicit "no" in the app holds a photo back
      source: "admission",
      formFound: consent.formFound,
      declinedChildren: consent.declined.size,
      usableFiles: usableCount,
      heldFiles: pool.length - usableCount,
    },
    suggestions: list,
    upcoming,
  };
}

// ── Media for the canvas ────────────────────────────────────────────────────

/** "…/o/journey%2Fmedia%2Fabc.jpg?alt=media&token=…" → "journey/media/abc.jpg" */
function storagePath(url) {
  const m = /\/o\/([^?#]+)/.exec(url);
  if (!m) return "";
  try {
    const p = decodeURIComponent(m[1]);
    return /^journey\/media\/[^/]+$/.test(p) ? p : "";
  } catch {
    return "";
  }
}

function sniff(buf) {
  if (buf.length >= 12 && buf.toString("latin1", 4, 8) === "ftyp") return "video/mp4";
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "video/webm";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (buf.toString("latin1", 0, 4) === "GIF8") return "image/gif";
  return null;
}

/**
 * One journey photo/video for this school, only when it may go in a public
 * reel (no staff-only entry, no child whose parent said no). "Not found" for anything else, so the route never says whose
 * photo a refused URL is.
 */
async function openMedia(schoolId, url) {
  if (!isJourneyMediaUrl(url)) throw new SuggestionError("Photo not found.", 404, "NOT_FOUND");
  const path = storagePath(url);
  if (!path) throw new SuggestionError("Photo not found.", 404, "NOT_FOUND");
  const consent = await cachedConsent(schoolId);
  const snap = await db.collection("journeyEntries").where("mediaUrl", "==", url).get();
  const entries = snap.docs.map(s => s.data()).filter(e => e.schoolId === schoolId);
  if (!entries.length) throw new SuggestionError("Photo not found.", 404, "NOT_FOUND");
  const ok = entries.every(e => e.visibility !== "staff_only" && e.studentId && !consent.declined.has(e.studentId));
  if (!ok) throw new SuggestionError("A parent of a child in this photo has said no to social media.", 403, "NO_CONSENT");

  const buffer = await store.read(path);
  if (!buffer || buffer.length > MAX_MEDIA_BYTES) throw new SuggestionError("Photo not found.", 404, "NOT_FOUND");
  const contentType = sniff(buffer);
  if (!contentType) throw new SuggestionError("Photo not found.", 404, "NOT_FOUND");
  return { buffer, contentType };
}

module.exports = { SuggestionError, suggestions, openMedia, publicConsent, _storagePath: storagePath, _clearCache: () => consentCache.clear() };
