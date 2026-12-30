/**
 * foodMenuService.js — Firestore-backed food menu
 * ──────────────────────────────────────────────────
 * Collection: foodMenus/{menuId}
 * Fields: menuId, date, mealType, itemName, unitType,
 *         branch, schoolId, centerId, center, createdAt, updatedAt
 */

const { db } = require("../firebaseAdmin");

const SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";
const col = () => db.collection("foodMenus");

function nowISO() { return new Date().toISOString(); }

function docToMenu(snap) {
  const d = snap.data() || {};
  return {
    id:        d.id        || snap.id,
    date:      d.date      || "",
    mealType:  d.mealType  || "",
    itemName:  d.itemName  || "",
    unitType:  d.unitType  || "",
    branch:    d.branch    || "",
    schoolId:  d.schoolId  || SCHOOL_ID,
    centerId:  d.centerId  || d.center || "",
    center:    d.centerId  || d.center || "",
    createdAt: d.createdAt || "",
    updatedAt: d.updatedAt || "",
  };
}

async function getMenus({ date, branch, schoolId = SCHOOL_ID, centerId } = {}) {
  let q = col().where("schoolId", "==", schoolId);
  if (date) q = q.where("date", "==", date);
  const snap = await q.get();
  let menus = snap.docs.map(docToMenu);
  if (branch)   menus = menus.filter(m => m.branch   === branch);
  if (centerId) menus = menus.filter(m => m.centerId === centerId);
  // Sort newest date first (JS — avoids composite index)
  menus.sort((a, b) => b.date.localeCompare(a.date));
  return menus;
}

function newMenuDoc(data, { schoolId = SCHOOL_ID, centerId = "", actorUserId = "system" } = {}) {
  // Include random suffix — Promise.all fires multiple calls in the same ms,
  // so Date.now() alone produces collisions causing overwrites (snacks bug).
  const menuId          = `MENU-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const resolvedCenter  = centerId || data.centerId || data.center || "";
  return {
    id:        menuId,
    date:      data.date     || new Date().toISOString().slice(0, 10),
    mealType:  data.mealType || "",
    itemName:  data.itemName || "",
    unitType:  data.unitType || "",
    branch:    data.branch   || "",
    schoolId,
    centerId:  resolvedCenter,
    center:    resolvedCenter,
    createdAt: nowISO(),
    updatedAt: nowISO(),
    createdBy: actorUserId,
    updatedBy: actorUserId,
  };
}

async function createMenu(data, ctx) {
  const doc = newMenuDoc(data, ctx);
  await col().doc(doc.id).set(doc);
  return doc;
}

const dayQuery = (schoolId, date) => col().where("schoolId", "==", schoolId).where("date", "==", date);

/** Replace a whole day in one step, so a failure cannot leave the day empty. */
async function replaceDay(date, meals, ctx) {
  const docs = meals.map(m => newMenuDoc({ ...m, date }, ctx));
  await db.runTransaction(async tx => {
    const snap = await tx.get(dayQuery(ctx.schoolId, date));
    snap.docs.forEach(d => tx.delete(d.ref));
    docs.forEach(d => tx.set(col().doc(d.id), d));
  });
  return docs;
}

/**
 * Set, change or (with an empty itemName) remove one meal of one day.
 * `allow(action)` is asked "create" for an empty meal and "edit" for a filled
 * one, from inside the transaction, where which of the two it is is certain.
 * Returns { menu } with menu null once removed, or { denied: action }.
 */
async function setMeal({ date, mealType, itemName, unitType }, ctx, allow = () => true) {
  return db.runTransaction(async tx => {
    const snap = await tx.get(dayQuery(ctx.schoolId, date));
    const rows = snap.docs.filter(d => d.data().mealType === mealType);
    if (!rows.length && !itemName) return { menu: null };
    const action = rows.length ? "edit" : "create";
    if (!allow(action)) return { denied: action };

    // Older saves could leave a meal with several rows; they become one.
    rows.slice(itemName ? 1 : 0).forEach(d => tx.delete(d.ref));
    if (!itemName) return { menu: null };
    if (rows.length) {
      const changes = { itemName, unitType, updatedAt: nowISO(), updatedBy: ctx.actorUserId || "system" };
      tx.update(rows[0].ref, changes);
      return { menu: { ...docToMenu(rows[0]), ...changes } };
    }
    const doc = newMenuDoc({ date, mealType, itemName, unitType }, ctx);
    tx.set(col().doc(doc.id), doc);
    return { menu: doc };
  });
}

/** Copy each { from, to } day, filling only the meals `to` does not have yet. */
async function copyDays(pairs, ctx) {
  return db.runTransaction(async tx => {
    const days = {};
    for (const date of new Set(pairs.flatMap(p => [p.from, p.to]))) {
      const snap = await tx.get(dayQuery(ctx.schoolId, date));
      days[date] = snap.docs.map(docToMenu).filter(m => m.itemName);
    }
    const created = [];
    for (const { from, to } of pairs) {
      const taken = new Set(days[to].map(m => m.mealType));
      for (const m of days[from]) {
        if (!taken.has(m.mealType)) created.push(newMenuDoc({ date: to, mealType: m.mealType, itemName: m.itemName, unitType: m.unitType }, ctx));
      }
    }
    created.forEach(d => tx.set(col().doc(d.id), d));
    return created;
  });
}

async function updateMenuByDate(date, data, { schoolId = SCHOOL_ID } = {}) {
  let q = col().where("schoolId", "==", schoolId).where("date", "==", date);
  const snap  = await q.get();
  const batch = db.batch();
  snap.docs.forEach(d => batch.update(d.ref, { ...data, updatedAt: nowISO() }));
  await batch.commit();
  return { updated: snap.size };
}

async function deleteMenuByDate(date, { schoolId = SCHOOL_ID } = {}) {
  let q = col().where("schoolId", "==", schoolId).where("date", "==", date);
  const snap  = await q.get();
  const batch = db.batch();
  snap.docs.forEach(d => batch.delete(d.ref));
  await batch.commit();
  return { deleted: snap.size };
}

module.exports = { getMenus, createMenu, replaceDay, setMeal, copyDays, updateMenuByDate, deleteMenuByDate };
