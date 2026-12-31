/**
 * franchiseAuditService.js — Franchise Management · brand audits
 * ─────────────────────────────────────────────────────────────────────
 *   franchiseAuditTemplates/{orgId}   the head office's own checklist
 *     sections: [{ id, name, points: [{ id, text }] }]
 *
 *   franchiseAudits/{id}   one visit:  draft ──publish──▶ published
 *     orgId, schoolId, visitDate, status, summary, score,
 *     sections  the checklist as it was when the audit began
 *     results   { [pointId]: { result, note, dueDate } }
 *     photos    { [pointId]: [{ id, path, contentType }] }
 *     results and photos are separate so that saving an answer never drops a
 *     photo that finished uploading meanwhile. A published audit never changes.
 *
 *   franchiseFixes/{auditId}__{pointId}   made by publish, one per point with a due date
 *     open ──the school sends proof──▶ submitted ──head office──▶ done
 *       ▲────────────── sent back with a reason ─────┘
 *     photos    what the auditor photographed
 *     proof     { photos }  what the school is getting ready to send
 *     rounds    [{ note, photos, submittedAt, returnReason, returnedAt }]
 *
 * Photos live in privateFileStore and are served only through a route that
 * has checked whose they are. Head office never receives who at the school
 * sent the proof.
 */
const crypto = require("node:crypto");
const { db } = require("../firebaseAdmin");
const { schoolToday } = require("../utils/schoolDate");
const store = require("./privateFileStore");
const { sniff } = require("./studentDocumentService");
const { FranchiseError, nowISO, notFound, notLinked, str, isRealDate, audit: log, schoolNames, orgOfSchool } = require("./franchiseShared");

const RESULTS = Object.freeze(["pass", "partly", "fail", "na"]);
const MARKS = { pass: 1, partly: 0.5, fail: 0 };
const MAX_PHOTOS = 5;                      // per point, and per proof
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_POINTS = 200;

const templates = () => db.collection("franchiseAuditTemplates");
const audits = () => db.collection("franchiseAudits");
const fixes = () => db.collection("franchiseFixes");
const newId = () => `p${crypto.randomBytes(6).toString("hex")}`;
const isId = v => typeof v === "string" && /^p[a-f0-9]{12}$/.test(v);

// ── Checklist ────────────────────────────────────────────────────────────────

const STARTER = [
  ["Brand and premises", ["Signboard is clean and matches the brand", "Reception is tidy and welcoming", "Brand colours, logo and posters are used correctly", "Classrooms are clean, bright and well kept"]],
  ["Safety", ["Entry and exit are controlled at all times", "Cameras are working", "Fire extinguishers are in date and easy to reach", "First-aid box is complete and in date", "Play equipment is safe and in good repair"]],
  ["Hygiene", ["Toilets are clean and child-friendly", "Drinking water is clean and within reach", "Food area is clean and food is covered"]],
  ["Teaching", ["The shared curriculum is being followed", "Lesson plans are up to date", "Children's work is on display", "Learning materials are enough and in good condition"]],
  ["Staff", ["Staff are in uniform and wear ID", "There are enough adults for the children in each class", "Staff training and checks are up to date"]],
  ["Parents and records", ["Attendance is marked in the app every day", "Fee records in the app are up to date", "Parent concerns are answered on time"]],
];
const fixedId = text => `p${crypto.createHash("sha1").update(text).digest("hex").slice(0, 12)}`;
const STARTER_SECTIONS = STARTER.map(([name, points]) => ({ id: fixedId(name), name, points: points.map(text => ({ id: fixedId(`${name}/${text}`), text })) }));

/** `extra(point)` adds fields of its own to each point; the opening checklist uses it for its days. */
function cleanTemplate(input, extra = () => ({})) {
  const seen = new Set();
  const idFor = v => { const id = isId(v) && !seen.has(v) ? v : newId(); seen.add(id); return id; };
  const sections = (Array.isArray(input?.sections) ? input.sections : []).map(s => ({
    id: idFor(s?.id), name: str(s?.name, 80),
    points: (Array.isArray(s?.points) ? s.points : []).map(p => ({ text: str(p?.text, 200), id: p?.id, extra: extra(p) })).filter(p => p.text).map(p => ({ id: idFor(p.id), text: p.text, ...p.extra })),
  })).filter(s => s.points.length);
  if (!sections.length) throw new FranchiseError("Add at least one point to check.");
  if (sections.some(s => !s.name)) throw new FranchiseError("Give every section a name.");
  if (sections.reduce((n, s) => n + s.points.length, 0) > MAX_POINTS) throw new FranchiseError(`A checklist can have at most ${MAX_POINTS} points.`);
  return sections;
}

async function getTemplate(org) {
  const snap = await templates().doc(org.orgId).get();
  return snap.exists ? { sections: snap.data().sections, starter: false } : { sections: STARTER_SECTIONS, starter: true };
}

async function saveTemplate(org, input, actor) {
  const sections = cleanTemplate(input);
  await templates().doc(org.orgId).set({ orgId: org.orgId, sections, updatedAt: nowISO(), updatedBy: actor.userId });
  await log("AUDIT_CHECKLIST_SAVED", { orgId: org.orgId, actor, details: { points: sections.reduce((n, s) => n + s.points.length, 0) } });
  return { sections, starter: false };
}

// ── Audits ───────────────────────────────────────────────────────────────────

const pointsOf = d => d.sections.flatMap(s => s.points);

/** Percent of the marks available; "not applicable" and unanswered points are left out. */
function scoreOf(d) {
  const marks = pointsOf(d).map(p => MARKS[d.results?.[p.id]?.result]).filter(m => m !== undefined);
  return marks.length ? Math.round((marks.reduce((a, b) => a + b, 0) / marks.length) * 100) : null;
}

const photoIds = list => (list || []).map(p => p.id);

function brief(id, d) {
  return {
    auditId: id, schoolId: d.schoolId, visitDate: d.visitDate, status: d.status, summary: d.summary || "",
    score: d.status === "published" ? d.score : scoreOf(d),
    points: pointsOf(d).length, answered: pointsOf(d).filter(p => d.results?.[p.id]?.result).length,
    failed: pointsOf(d).filter(p => d.results?.[p.id]?.result === "fail").length,
    publishedAt: d.publishedAt || "",
  };
}

function full(id, d) {
  return {
    ...brief(id, d),
    sections: d.sections.map(s => ({ id: s.id, name: s.name, points: s.points.map(p => {
      const r = d.results?.[p.id] || {};
      return { id: p.id, text: p.text, result: r.result || "", note: r.note || "", dueDate: r.dueDate || "", photos: photoIds(d.photos?.[p.id]) };
    }) })),
  };
}

async function owned(col, org, id, what) {
  const snap = await col().doc(String(id || "x")).get();
  if (!snap.exists || snap.data().orgId !== org.orgId) throw notFound(what);
  return { id: snap.id, data: snap.data() };
}

async function listAudits(org) {
  const snap = await audits().where("orgId", "==", org.orgId).get();
  const names = await schoolNames([...new Set([...org.schoolIds, ...snap.docs.map(d => d.data().schoolId)])]);
  return {
    audits: snap.docs.map(d => ({ ...brief(d.id, d.data()), ...names.get(d.data().schoolId) }))
      .sort((a, b) => b.visitDate.localeCompare(a.visitDate) || a.name.localeCompare(b.name)),
    schools: org.schoolIds.map(schoolId => ({ schoolId, ...names.get(schoolId) })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

async function getAudit(org, id) {
  const { id: auditId, data } = await owned(audits, org, id, "Audit");
  return { ...full(auditId, data), ...(await schoolNames([data.schoolId])).get(data.schoolId) };
}

async function startAudit(org, input, actor, today = schoolToday()) {
  const schoolId = str(input?.schoolId, 64);
  if (!org.schoolIds.includes(schoolId)) throw notLinked();
  const visitDate = str(input?.visitDate, 10);
  if (!isRealDate(visitDate) || visitDate > today) throw new FranchiseError("Enter the day of the visit, today or earlier.");
  const { sections } = await getTemplate(org);
  const now = nowISO();
  const doc = { orgId: org.orgId, schoolId, visitDate, status: "draft", sections, results: {}, photos: {}, summary: "", score: null, createdAt: now, createdBy: actor.userId, updatedAt: now };
  const ref = audits().doc();
  await ref.set(doc);
  return getAudit(org, ref.id);
}

/** Change a draft inside a transaction. `fn(data)` returns the update. */
async function changeDraft(org, id, fn) {
  const ref = audits().doc(String(id || "x"));
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || d.orgId !== org.orgId) throw notFound("Audit");
    if (d.status !== "draft") throw new FranchiseError("This audit has been published, so it can no longer change.", 409, "PUBLISHED");
    const out = await fn(d, tx);
    tx.update(ref, { ...out, updatedAt: nowISO() });
    return d;
  });
}

const hasPoint = (d, pointId) => pointsOf(d).some(p => p.id === pointId);

async function savePoint(org, id, pointId, input) {
  const result = RESULTS.includes(input?.result) ? input.result : "";
  const dueDate = str(input?.dueDate, 10);
  if (dueDate && !isRealDate(dueDate)) throw new FranchiseError("That due date is not a real date.");
  // Only a point that needs work carries a date.
  const row = { result, note: str(input?.note, 1000), dueDate: ["fail", "partly"].includes(result) ? dueDate : "" };
  await changeDraft(org, id, d => {
    if (!hasPoint(d, pointId)) throw notFound("Point");
    return { [`results.${pointId}`]: row };
  });
  return { point: { id: pointId, ...row } };
}

async function saveSummary(org, id, summary) {
  await changeDraft(org, id, () => ({ summary: str(summary, 2000) }));
  return {};
}

async function storePhoto(folder, buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new FranchiseError("Choose a photo first.");
  const kind = sniff(buffer);
  if (!kind || !kind.contentType.startsWith("image/")) throw new FranchiseError("Use a JPG, PNG or WebP photo.", 415, "BAD_FILE");
  const id = newId();
  const photo = { id, path: `franchise-audits/${folder}/${id}.${kind.ext}`, contentType: kind.contentType };
  await store.save(photo.path, buffer, kind.contentType);
  return photo;
}
const dropFiles = list => Promise.all(list.map(p => store.remove(p.path).catch(e => console.warn("[franchise] photo not removed:", e.message))));
const tooMany = () => new FranchiseError(`At most ${MAX_PHOTOS} photos here.`, 400, "TOO_MANY");

async function addPhoto(org, id, pointId, buffer) {
  const { data } = await owned(audits, org, id, "Audit");
  if (!hasPoint(data, pointId)) throw notFound("Point");
  const photo = await storePhoto(`${org.orgId}/${id}`, buffer);
  try {
    await changeDraft(org, id, d => {
      const list = d.photos?.[pointId] || [];
      if (list.length >= MAX_PHOTOS) throw tooMany();
      return { [`photos.${pointId}`]: [...list, photo] };
    });
  } catch (e) { await dropFiles([photo]); throw e; }
  return { photoId: photo.id };
}

async function removePhoto(org, id, photoId) {
  let gone;
  await changeDraft(org, id, d => {
    const pointId = Object.keys(d.photos || {}).find(k => d.photos[k].some(p => p.id === photoId));
    if (!pointId) throw notFound("Photo");
    gone = d.photos[pointId].find(p => p.id === photoId);
    return { [`photos.${pointId}`]: d.photos[pointId].filter(p => p.id !== photoId) };
  });
  await dropFiles([gone]);
  return {};
}

async function deleteDraft(org, id, actor) {
  const ref = audits().doc(String(id || "x"));
  const d = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : null;
    if (!data || data.orgId !== org.orgId) throw notFound("Audit");
    if (data.status !== "draft") throw new FranchiseError("A published audit cannot be deleted.", 409, "PUBLISHED");
    tx.delete(ref);
    return data;
  });
  await dropFiles(Object.values(d.photos || {}).flat());
  await log("AUDIT_DELETED", { orgId: org.orgId, schoolId: d.schoolId, actor, details: { visitDate: d.visitDate } });
  return {};
}

/** Freeze the audit, show it to the school and turn its dated points into fixes. */
async function publish(org, id, actor, today = schoolToday()) {
  let made = [];
  let score = null;
  const before = await changeDraft(org, id, (d, tx) => {
    if (!org.schoolIds.includes(d.schoolId)) throw notLinked();
    const points = pointsOf(d);
    const left = points.filter(p => !d.results?.[p.id]?.result).length;
    if (left) throw new FranchiseError(`${left} ${left === 1 ? "point is" : "points are"} not answered yet.`, 400, "NOT_FINISHED");
    if (points.some(p => d.results[p.id].result === "fail" && !d.results[p.id].dueDate)) throw new FranchiseError("Give every failed point a date to fix it by.", 400, "NEEDS_DATE");
    if (points.some(p => d.results[p.id].dueDate && d.results[p.id].dueDate < today)) throw new FranchiseError("A date to fix something by has already passed. Change it first.", 400, "PAST_DATE");
    score = scoreOf(d);
    const now = nowISO();
    made = d.sections.flatMap(s => s.points.map(p => ({ p, section: s.name, r: d.results[p.id] }))).filter(x => x.r.dueDate);
    for (const { p, section, r } of made) {
      tx.set(fixes().doc(`${id}__${p.id}`), {
        orgId: org.orgId, schoolId: d.schoolId, auditId: id, visitDate: d.visitDate, section, text: p.text, note: r.note, dueDate: r.dueDate,
        status: "open", photos: d.photos?.[p.id] || [], proof: { photos: [] }, rounds: [], createdAt: now, updatedAt: now,
      });
    }
    return { status: "published", score, publishedAt: now, publishedBy: actor.userId };
  });
  await log("AUDIT_PUBLISHED", { orgId: org.orgId, schoolId: before.schoolId, actor, details: { visitDate: before.visitDate, score, fixes: made.length } });
  return { audit: await getAudit(org, id), fixes: made.length, schoolId: before.schoolId, score };
}

// ── Fixes ────────────────────────────────────────────────────────────────────

/** `side` "school" also sees the photos it is still getting ready. */
function toFix(id, d, side, today = schoolToday()) {
  return {
    fixId: id, auditId: d.auditId, schoolId: d.schoolId, visitDate: d.visitDate, section: d.section, text: d.text, note: d.note || "",
    dueDate: d.dueDate, status: d.status, overdue: d.status === "open" && d.dueDate < today, photos: photoIds(d.photos),
    rounds: (d.rounds || []).map(r => ({ note: r.note, photos: photoIds(r.photos), submittedAt: r.submittedAt, returnReason: r.returnReason || "", returnedAt: r.returnedAt || "" })),
    doneAt: d.doneAt || "",
    ...(side === "school" ? { ready: photoIds(d.proof?.photos) } : {}),
  };
}
// Waiting for someone first, then by due date.
const ORDER = { submitted: 0, open: 1, done: 2 };
const byUrgency = (a, b) => ORDER[a.status] - ORDER[b.status] || a.dueDate.localeCompare(b.dueDate);

async function listFixes(org) {
  const snap = await fixes().where("orgId", "==", org.orgId).get();
  const names = await schoolNames([...new Set(snap.docs.map(d => d.data().schoolId))]);
  return { fixes: snap.docs.filter(d => org.schoolIds.includes(d.data().schoolId)).map(d => ({ ...toFix(d.id, d.data(), "office"), ...names.get(d.data().schoolId) })).sort(byUrgency) };
}

async function changeFix(owns, id, fn) {
  const ref = fixes().doc(String(id || "x"));
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || !owns(d)) throw notFound("Fix");
    const patch = { ...fn(d), updatedAt: nowISO() };
    tx.update(ref, patch);
    return { ...d, ...patch };
  });
}
const ofOrg = org => d => d.orgId === org.orgId && org.schoolIds.includes(d.schoolId);

/** Head office is satisfied: from the proof, or from seeing it on a visit. */
async function acceptFix(org, id, actor) {
  const d = await changeFix(ofOrg(org), id, x => {
    if (x.status === "done") throw new FranchiseError("This is already marked fixed.", 409, "BAD_STATUS");
    return { status: "done", doneAt: nowISO(), doneBy: actor.userId };
  });
  await log("FIX_ACCEPTED", { orgId: org.orgId, schoolId: d.schoolId, actor, details: { text: d.text } });
  return { fix: toFix(id, d, "office") };
}

async function returnFix(org, id, input, actor, today = schoolToday()) {
  const reason = str(input?.reason, 500), dueDate = str(input?.dueDate, 10);
  if (!reason) throw new FranchiseError("Say what still needs to be done.");
  if (!isRealDate(dueDate) || dueDate < today) throw new FranchiseError("Enter a new date to fix it by, today or later.");
  const d = await changeFix(ofOrg(org), id, x => {
    if (x.status !== "submitted") throw new FranchiseError("The school has not sent proof for this yet.", 409, "BAD_STATUS");
    const rounds = x.rounds.map((r, i) => (i === x.rounds.length - 1 ? { ...r, returnReason: reason, returnedAt: nowISO() } : r));
    return { status: "open", dueDate, rounds };
  });
  await log("FIX_RETURNED", { orgId: org.orgId, schoolId: d.schoolId, actor, details: { text: d.text, reason } });
  return { fix: toFix(id, d, "office"), schoolId: d.schoolId, text: d.text, dueDate };
}

// ── The school's side ────────────────────────────────────────────────────────

async function linkedOrg(schoolId) {
  const org = await orgOfSchool(schoolId);
  if (!org) throw notFound("Head office");
  return org;
}
const ofSchool = (org, schoolId) => d => d.orgId === org.orgId && d.schoolId === schoolId;

async function mine(schoolId) {
  const org = await orgOfSchool(schoolId);
  if (!org) return { audits: [], fixes: [] };
  const [a, f] = await Promise.all([audits, fixes].map(col => col().where("orgId", "==", org.orgId).where("schoolId", "==", schoolId).get()));
  return {
    audits: a.docs.filter(d => d.data().status === "published").map(d => full(d.id, d.data())).sort((x, y) => y.visitDate.localeCompare(x.visitDate)),
    fixes: f.docs.map(d => toFix(d.id, d.data(), "school")).sort((x, y) => (x.status === "done") - (y.status === "done") || x.dueDate.localeCompare(y.dueDate)),
  };
}

const mustBeOpen = d => { if (d.status !== "open") throw new FranchiseError("This fix is not waiting for proof.", 409, "BAD_STATUS"); };

async function addProofPhoto(schoolId, id, buffer) {
  const org = await linkedOrg(schoolId);
  const snap = await fixes().doc(String(id || "x")).get();
  if (!snap.exists || !ofSchool(org, schoolId)(snap.data())) throw notFound("Fix");
  mustBeOpen(snap.data());
  const photo = await storePhoto(`${org.orgId}/${snap.data().auditId}/proof`, buffer);
  try {
    await changeFix(ofSchool(org, schoolId), id, d => {
      mustBeOpen(d);
      const list = d.proof?.photos || [];
      if (list.length >= MAX_PHOTOS) throw tooMany();
      return { proof: { photos: [...list, photo] } };
    });
  } catch (e) { await dropFiles([photo]); throw e; }
  return { photoId: photo.id };
}

async function removeProofPhoto(schoolId, id, photoId) {
  const org = await linkedOrg(schoolId);
  let gone;
  await changeFix(ofSchool(org, schoolId), id, d => {
    mustBeOpen(d);
    gone = (d.proof?.photos || []).find(p => p.id === photoId);
    if (!gone) throw notFound("Photo");
    return { proof: { photos: d.proof.photos.filter(p => p.id !== photoId) } };
  });
  await dropFiles([gone]);
  return {};
}

async function submitProof(schoolId, id, input, actor) {
  const org = await linkedOrg(schoolId);
  const note = str(input?.note, 1000);
  const d = await changeFix(ofSchool(org, schoolId), id, x => {
    mustBeOpen(x);
    const photos = x.proof?.photos || [];
    if (!photos.length) throw new FranchiseError("Add at least one photo as proof.", 400, "NEEDS_PHOTO");
    return { status: "submitted", proof: { photos: [] }, rounds: [...(x.rounds || []), { note, photos, submittedAt: nowISO(), submittedBy: actor.userId }] };
  });
  await log("FIX_SUBMITTED", { orgId: org.orgId, schoolId, actor, details: { text: d.text } });
  return { fix: toFix(id, d, "school") };
}

// ── Photos ───────────────────────────────────────────────────────────────────

async function readPhoto(list, photoId) {
  const p = list.find(x => x.id === photoId);
  if (!p) throw notFound("Photo");
  return { buffer: await store.read(p.path), contentType: p.contentType };
}
const auditPhotos = d => Object.values(d.photos || {}).flat();
const fixPhotos = d => [...(d.photos || []), ...(d.rounds || []).flatMap(r => r.photos || [])];

const openAuditPhoto = async (org, id, photoId) => readPhoto(auditPhotos((await owned(audits, org, id, "Audit")).data), photoId);
const openFixPhoto = async (org, id, photoId) => readPhoto(fixPhotos((await owned(fixes, org, id, "Fix")).data), photoId);

async function openMyAuditPhoto(schoolId, id, photoId) {
  const { data } = await owned(audits, await linkedOrg(schoolId), id, "Audit");
  if (data.schoolId !== schoolId || data.status !== "published") throw notFound("Audit");
  return readPhoto(auditPhotos(data), photoId);
}
async function openMyFixPhoto(schoolId, id, photoId) {
  const { data } = await owned(fixes, await linkedOrg(schoolId), id, "Fix");
  if (data.schoolId !== schoolId) throw notFound("Fix");
  return readPhoto([...fixPhotos(data), ...(data.proof?.photos || [])], photoId);
}

/** Map schoolId → last score and what is still to be fixed, for the overview. */
async function summary(orgId, today = schoolToday()) {
  const [a, f] = await Promise.all([audits, fixes].map(col => col().where("orgId", "==", orgId).get()));
  const out = new Map();
  const of = id => { if (!out.has(id)) out.set(id, { score: null, visitDate: "", openFixes: 0, overdueFixes: 0, toCheck: 0 }); return out.get(id); };
  for (const d of a.docs.map(x => x.data()).filter(x => x.status === "published")) {
    const s = of(d.schoolId);
    if (`${d.visitDate} ${d.publishedAt}` > `${s.visitDate} ${s.at || ""}`) Object.assign(s, { score: d.score, visitDate: d.visitDate, at: d.publishedAt });
  }
  for (const d of f.docs.map(x => x.data()).filter(x => x.status !== "done")) {
    const s = of(d.schoolId);
    s.openFixes++;
    if (d.status === "submitted") s.toCheck++;
    else if (d.dueDate < today) s.overdueFixes++;
  }
  for (const s of out.values()) delete s.at;
  return out;
}

module.exports = {
  RESULTS, MAX_PHOTOS, MAX_PHOTO_BYTES, STARTER_SECTIONS, scoreOf, cleanTemplate, fixedId, newId,
  getTemplate, saveTemplate, listAudits, getAudit, startAudit, savePoint, saveSummary, addPhoto, removePhoto, deleteDraft, publish,
  listFixes, acceptFix, returnFix, mine, addProofPhoto, removeProofPhoto, submitProof,
  openAuditPhoto, openFixPhoto, openMyAuditPhoto, openMyFixPhoto, summary,
};
