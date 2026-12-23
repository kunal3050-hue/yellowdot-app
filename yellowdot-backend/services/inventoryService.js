/**
 * inventoryService.js — Inventory & School Store
 * ─────────────────────────────────────────────────────────────────────────────
 *   inventoryItems/{id}  — one stock item: name, category, unit, qty, reorder
 *                          level, location; optionally for sale in the store
 *                          (price, store group such as "School T-shirt" and a
 *                          variant such as "Size 4")
 *   stockMovements/{id}  — every change to an item's qty: in (received), out
 *                          (used, damaged, lost), adjust (a stock count) and
 *                          sale (a store order handed over), with qty after
 *   assets/{id}          — the fixed-asset register: furniture, electronics,
 *                          toys… with condition, location and purchase info
 *   storeOrders/{id}     — a parent's order for one child: lines with the price
 *                          at the time, total, paid (cash/UPI at the office)
 *                          and status placed → handed_over, or cancelled
 *
 * None of these is one of the twelve orphaned finance collections.
 *
 * ── Store rules (agreed with the owner, 2026-12-23) ──────────────────────────
 * Parents order on the phone and pay at school; there is no online payment and
 * no link to fee billing. Stock leaves the shelf only when the office hands an
 * order over: that writes one "sale" movement per line in the same
 * transaction, and is refused if the shelf is short. Until then the order
 * holds its quantity back: what a parent can order is qty minus what open
 * orders already hold. A parent may cancel only their own order while it is
 * placed and unpaid; the office may cancel any order not yet handed over, once
 * it is marked unpaid.
 *
 * Quantities allow two decimals (kg, litres). Money is summed in paise via
 * billingMoney. Every lookup by id checks schoolId; another school's record is
 * "not found".
 */

const { db } = require("../firebaseAdmin");
const { money, sumMoney, today, isISODate } = require("./billingMoney");

const items     = () => db.collection("inventoryItems");
const movements = () => db.collection("stockMovements");
const assetsCol = () => db.collection("assets");
const orders    = () => db.collection("storeOrders");

const ITEM_CATEGORIES = [
  { id: "stationery", label: "Stationery" },
  { id: "art",        label: "Art & craft supplies" },
  { id: "teaching",   label: "Teaching materials" },
  { id: "books",      label: "Books" },
  { id: "uniform",    label: "Uniforms" },
  { id: "kits",       label: "Kits & bags" },
  { id: "toys",       label: "Toys & play" },
  { id: "cleaning",   label: "Cleaning & hygiene" },
  { id: "kitchen",    label: "Kitchen & food" },
  { id: "medical",    label: "First aid" },
  { id: "other",      label: "Other" },
];
const UNITS = ["pcs", "pack", "box", "set", "pair", "ream", "kg", "litre", "bottle", "roll"];

const ASSET_CATEGORIES = [
  { id: "furniture",   label: "Furniture" },
  { id: "electronics", label: "Electronics" },
  { id: "play",        label: "Toys & play equipment" },
  { id: "outdoor",     label: "Outdoor & playground" },
  { id: "teaching",    label: "Teaching aids" },
  { id: "kitchen",     label: "Kitchen & appliances" },
  { id: "safety",      label: "Safety & security" },
  { id: "other",       label: "Other" },
];
const CONDITIONS = [
  { id: "new",          label: "New" },
  { id: "good",         label: "Good" },
  { id: "fair",         label: "Fair" },
  { id: "needs_repair", label: "Needs repair" },
  { id: "broken",       label: "Broken" },
  { id: "disposed",     label: "Disposed" },
];

const OUT_REASONS = [
  { id: "used",     label: "Used in class" },
  { id: "damaged",  label: "Damaged" },
  { id: "lost",     label: "Lost" },
  { id: "expired",  label: "Expired" },
  { id: "given",    label: "Given away" },
  { id: "other",    label: "Other" },
];

const PAYMENT_MODES = [
  { id: "cash", label: "Cash" },
  { id: "upi",  label: "UPI" },
  { id: "card", label: "Card" },
  { id: "bank", label: "Bank transfer" },
];

const ORDER_STATUSES = ["placed", "handed_over", "cancelled"];

const MAX_QTY        = 1_000_000;
const MAX_PRICE      = 1_000_000;   // ₹10 lakh: a typo guard
const MAX_LINES      = 20;
const MAX_LINE_QTY   = 20;
const MAX_OPEN_ORDERS = 10;         // per parent: stops a stuck button filling the queue

const label = list => Object.fromEntries(list.map(x => [x.id, x.label]));
const ITEM_CAT_LABEL  = label(ITEM_CATEGORIES);
const ASSET_CAT_LABEL = label(ASSET_CATEGORIES);
const CONDITION_LABEL = label(CONDITIONS);
const OUT_LABEL       = label(OUT_REASONS);
const MODE_LABEL      = label(PAYMENT_MODES);

class InventoryError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "InventoryError";
    this.status = status;
    this.code = code;
  }
}
const invalid  = msg => new InventoryError(msg, 400, "INVALID");
const notFound = what => new InventoryError(`${what} not found.`, 404, "NOT_FOUND");

const text   = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const nowISO = () => new Date().toISOString();
const qtyOf  = v => Math.round(Number(v || 0) * 100) / 100;
const safeId = id => typeof id === "string" && id && !id.includes("/");

function isRealDate(v) {
  if (!isISODate(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function parseNumber(v) {
  const raw = typeof v === "string" ? v.replace(/[,₹\s]/g, "") : v;
  if (raw === "" || raw === null || raw === undefined) return NaN;
  return Number(raw);
}
function twoDecimals(n) {
  return Math.round(n * 100) === Math.round(n * 100 * 1000) / 1000;
}
function cleanQty(v, what, { allowZero = true } = {}) {
  const n = parseNumber(v);
  if (!Number.isFinite(n) || n < 0 || (!allowZero && n === 0)) {
    throw invalid(allowZero ? `${what} cannot be negative.` : `${what} must be above zero.`);
  }
  if (n > MAX_QTY) throw invalid(`${what} is too large. Check it and try again.`);
  if (!twoDecimals(n)) throw invalid(`${what}: use at most two decimal places.`);
  return qtyOf(n);
}
function cleanPrice(v, what) {
  const n = parseNumber(v);
  if (!Number.isFinite(n) || n < 0) throw invalid(`Enter ${what} of zero or more.`);
  if (n > MAX_PRICE) throw invalid(`${what[0].toUpperCase()}${what.slice(1)} is too large. Check it and try again.`);
  if (!twoDecimals(n)) throw invalid("Use at most two decimal places for money.");
  return money(n);
}
function cleanDate(v, what, { future = false } = {}) {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (!isRealDate(s)) throw invalid(`${what} is not a real date.`);
  if (!future && s > today()) throw invalid(`${what} cannot be in the future.`);
  return s;
}

// ── Items ────────────────────────────────────────────────────────────────────

function toItem(id, d) {
  const qty = qtyOf(d.qty);
  const reorderLevel = qtyOf(d.reorderLevel);
  return {
    id,
    name:          d.name || "",
    category:      d.category || "other",
    categoryLabel: ITEM_CAT_LABEL[d.category] || "Other",
    unit:          d.unit || "pcs",
    qty,
    reorderLevel,
    low:           reorderLevel > 0 && qty <= reorderLevel,
    location:      d.location || "",
    note:          d.note || "",
    active:        d.active !== false,
    forSale:       d.forSale === true,
    price:         money(d.price),
    storeGroup:    d.storeGroup || "",
    variantLabel:  d.variantLabel || "",
    storeNote:     d.storeNote || "",
    createdAt:     d.createdAt || "",
    updatedAt:     d.updatedAt || "",
    updatedByName: d.updatedByName || "",
  };
}

/** Item fields a person may set. qty is set only on create (as the opening stock); after that only movements change it. */
function cleanItem(data = {}, { partial = false } = {}) {
  const out = {};
  const has = k => data[k] !== undefined;
  if (!partial || has("name")) {
    out.name = text(data.name, 80);
    if (!out.name) throw invalid("Give the item a name.");
  }
  if (!partial || has("category")) {
    if (!ITEM_CAT_LABEL[data.category]) throw invalid("Choose a category.");
    out.category = data.category;
  }
  if (!partial || has("unit")) {
    const unit = data.unit || "pcs";
    if (!UNITS.includes(unit)) throw invalid("Choose a unit.");
    out.unit = unit;
  }
  if (!partial || has("reorderLevel")) out.reorderLevel = cleanQty(data.reorderLevel || 0, "Reorder level");
  if (!partial || has("location"))     out.location = text(data.location, 80);
  if (!partial || has("note"))         out.note = text(data.note, 300);
  if (!partial || has("active"))       out.active = data.active !== false;
  if (!partial || has("forSale"))      out.forSale = data.forSale === true;
  if (!partial || has("price"))        out.price = cleanPrice(data.price || 0, "a price");
  if (!partial || has("storeGroup"))   out.storeGroup = text(data.storeGroup, 80);
  if (!partial || has("variantLabel")) out.variantLabel = text(data.variantLabel, 40);
  if (!partial || has("storeNote"))    out.storeNote = text(data.storeNote, 300);
  return out;
}

async function ownedItem(schoolId, id) {
  if (!safeId(id)) throw notFound("Item");
  const snap = await items().doc(id).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw notFound("Item");
  return snap;
}

async function listItems(schoolId, { includeInactive = true } = {}) {
  const snap = await items().where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(s => toItem(s.id, s.data()))
    .filter(i => includeInactive || i.active)
    .sort((a, b) => a.name.localeCompare(b.name) || a.variantLabel.localeCompare(b.variantLabel, undefined, { numeric: true }));
}

async function getItem(schoolId, id) {
  const snap = await ownedItem(schoolId, id);
  return toItem(snap.id, snap.data());
}

function assertSellable(fields) {
  if (fields.forSale && !(fields.price > 0)) throw invalid("Set a price above zero to sell this in the store.");
}

async function createItem(schoolId, data, { actor }) {
  const fields = cleanItem(data);
  assertSellable(fields);
  const opening = cleanQty(data.qty || 0, "Opening stock");
  const now = nowISO();
  const doc = {
    ...fields, qty: opening, schoolId,
    createdBy: actor.id, createdByName: actor.name || "",
    updatedByName: actor.name || "", createdAt: now, updatedAt: now,
  };
  const ref = items().doc();
  const mref = movements().doc();
  const batch = db.batch();
  batch.set(ref, doc);
  if (opening > 0) {
    batch.set(mref, movementDoc(schoolId, ref.id, doc, { type: "in", change: opening, qtyAfter: opening, note: "Opening stock", actor, now }));
  }
  await batch.commit();
  return toItem(ref.id, doc);
}

async function updateItem(schoolId, id, data, { actor }) {
  if (data.qty !== undefined) throw invalid("Change the quantity with Stock in, Stock out or a stock count, so it is recorded.");
  const fields = cleanItem(data, { partial: true });
  if (!Object.keys(fields).length) throw invalid("Nothing to change.");
  if (!safeId(id)) throw notFound("Item");
  return db.runTransaction(async tx => {
    const ref = items().doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) throw notFound("Item");
    const after = { ...snap.data(), ...fields, updatedAt: nowISO(), updatedByName: actor.name || "" };
    assertSellable(after);
    tx.update(ref, { ...fields, updatedAt: after.updatedAt, updatedByName: after.updatedByName });
    return toItem(id, after);
  });
}

/** Delete is refused while an open store order holds the item; history keeps its name. */
async function removeItem(schoolId, id) {
  await ownedItem(schoolId, id);
  const open = await openOrders(schoolId);
  if (open.some(o => o.lines.some(l => l.itemId === id))) {
    throw new InventoryError("An open store order includes this item. Hand it over or cancel it first, or switch the item off instead.", 409, "IN_USE");
  }
  await items().doc(id).delete();
  return { deleted: id };
}

// ── Stock movements ──────────────────────────────────────────────────────────

function movementDoc(schoolId, itemId, item, { type, change, qtyAfter, reason = "", note = "", supplier = "", unitCost = 0, date, orderId = "", actor, now }) {
  return {
    schoolId, itemId,
    itemName: item.name || "", variantLabel: item.variantLabel || "", unit: item.unit || "pcs",
    type, change: qtyOf(change), qtyAfter: qtyOf(qtyAfter),
    reason, note, supplier, unitCost: money(unitCost), orderId,
    date: date || today(),
    by: actor.id, byName: actor.name || "", at: now,
  };
}

function toMovement(id, d) {
  return {
    id,
    itemId: d.itemId || "", itemName: d.itemName || "", variantLabel: d.variantLabel || "", unit: d.unit || "pcs",
    type: d.type || "", change: qtyOf(d.change), qtyAfter: qtyOf(d.qtyAfter),
    reason: d.reason || "", reasonLabel: OUT_LABEL[d.reason] || "",
    note: d.note || "", supplier: d.supplier || "", unitCost: money(d.unitCost), orderId: d.orderId || "",
    date: d.date || "", byName: d.byName || "", at: d.at || "",
  };
}

/**
 * One recorded change to an item's stock.
 *   in:     { qty, supplier?, unitCost?, date?, note? }
 *   out:    { qty, reason, date?, note? }        — never below zero
 *   adjust: { qty (the counted quantity), note } — a stock count
 */
async function recordMovement(schoolId, itemId, type, data, { actor }) {
  if (!["in", "out", "adjust"].includes(type)) throw invalid("Unknown stock change.");
  const date = cleanDate(data.date || today(), "The date");
  const note = text(data.note, 300);
  let qty, reason = "", supplier = "", unitCost = 0;
  if (type === "adjust") {
    qty = cleanQty(data.qty, "Counted quantity");
    if (!note) throw invalid("Say why the count differs, for example \"monthly stock count\".");
  } else {
    qty = cleanQty(data.qty, "Quantity", { allowZero: false });
  }
  if (type === "out") {
    if (!OUT_LABEL[data.reason]) throw invalid("Choose why the stock went out.");
    reason = data.reason;
  }
  if (type === "in") {
    supplier = text(data.supplier, 80);
    unitCost = data.unitCost === undefined || data.unitCost === "" ? 0 : cleanPrice(data.unitCost, "a cost");
  }
  if (!safeId(itemId)) throw notFound("Item");

  return db.runTransaction(async tx => {
    const ref = items().doc(itemId);
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().schoolId !== schoolId) throw notFound("Item");
    const item = snap.data();
    const before = qtyOf(item.qty);
    let after;
    if (type === "in") after = qtyOf(before + qty);
    else if (type === "out") {
      if (qty > before) throw new InventoryError(`Only ${before} ${item.unit || "pcs"} in stock.`, 409, "SHORT");
      after = qtyOf(before - qty);
    } else after = qty;
    const change = qtyOf(after - before);
    if (type === "adjust" && change === 0) throw invalid("The count matches the stock already recorded.");
    if (after > MAX_QTY) throw invalid("That would put too much stock on record. Check the quantity.");

    const now = nowISO();
    tx.update(ref, { qty: after, updatedAt: now, updatedByName: actor.name || "" });
    tx.set(movements().doc(), movementDoc(schoolId, itemId, item, { type, change, qtyAfter: after, reason, note, supplier, unitCost, date, actor, now }));
    return toItem(itemId, { ...item, qty: after, updatedAt: now, updatedByName: actor.name || "" });
  });
}

async function listMovements(schoolId, { itemId, from, to, type } = {}) {
  let q = movements().where("schoolId", "==", schoolId);
  if (itemId) q = q.where("itemId", "==", itemId);
  const snap = await q.get();
  return snap.docs
    .map(s => toMovement(s.id, s.data()))
    .filter(m => (!from || m.date >= from) && (!to || m.date <= to) && (!type || m.type === type))
    .sort((a, b) => b.at.localeCompare(a.at));
}

// ── Assets ───────────────────────────────────────────────────────────────────

function toAsset(id, d) {
  return {
    id,
    name: d.name || "", tag: d.tag || "",
    category: d.category || "other", categoryLabel: ASSET_CAT_LABEL[d.category] || "Other",
    quantity: Number(d.quantity || 1),
    location: d.location || "",
    condition: d.condition || "good", conditionLabel: CONDITION_LABEL[d.condition] || "Good",
    purchaseDate: d.purchaseDate || "", purchasePrice: money(d.purchasePrice),
    supplier: d.supplier || "", warrantyUntil: d.warrantyUntil || "",
    note: d.note || "",
    createdAt: d.createdAt || "", updatedAt: d.updatedAt || "", updatedByName: d.updatedByName || "",
  };
}

function cleanAsset(data = {}, { partial = false } = {}) {
  const out = {};
  const has = k => data[k] !== undefined;
  if (!partial || has("name")) {
    out.name = text(data.name, 80);
    if (!out.name) throw invalid("Give the asset a name.");
  }
  if (!partial || has("tag"))      out.tag = text(data.tag, 40);
  if (!partial || has("category")) {
    if (!ASSET_CAT_LABEL[data.category]) throw invalid("Choose a category.");
    out.category = data.category;
  }
  if (!partial || has("quantity")) {
    const n = parseNumber(data.quantity ?? 1);
    if (!Number.isInteger(n) || n < 1 || n > 10_000) throw invalid("Quantity must be a whole number from 1.");
    out.quantity = n;
  }
  if (!partial || has("location"))  out.location = text(data.location, 80);
  if (!partial || has("condition")) {
    const c = data.condition || "good";
    if (!CONDITION_LABEL[c]) throw invalid("Choose a condition.");
    out.condition = c;
  }
  if (!partial || has("purchaseDate"))  out.purchaseDate = cleanDate(data.purchaseDate, "The purchase date");
  if (!partial || has("purchasePrice")) out.purchasePrice = data.purchasePrice === "" || data.purchasePrice == null ? 0 : cleanPrice(data.purchasePrice, "a price");
  if (!partial || has("supplier"))      out.supplier = text(data.supplier, 80);
  if (!partial || has("warrantyUntil")) out.warrantyUntil = cleanDate(data.warrantyUntil, "The warranty date", { future: true });
  if (!partial || has("note"))          out.note = text(data.note, 300);
  return out;
}

async function ownedAsset(schoolId, id) {
  if (!safeId(id)) throw notFound("Asset");
  const snap = await assetsCol().doc(id).get();
  if (!snap.exists || snap.data().schoolId !== schoolId) throw notFound("Asset");
  return snap;
}

async function assertTagFree(schoolId, tag, exceptId = "") {
  if (!tag) return;
  const snap = await assetsCol().where("schoolId", "==", schoolId).where("tag", "==", tag).get();
  if (snap.docs.some(d => d.id !== exceptId)) throw new InventoryError(`Asset tag ${tag} is already used.`, 409, "DUPLICATE_TAG");
}

async function listAssets(schoolId) {
  const snap = await assetsCol().where("schoolId", "==", schoolId).get();
  return snap.docs.map(s => toAsset(s.id, s.data())).sort((a, b) => a.name.localeCompare(b.name));
}

async function createAsset(schoolId, data, { actor }) {
  const fields = cleanAsset(data);
  await assertTagFree(schoolId, fields.tag);
  const now = nowISO();
  const doc = { ...fields, schoolId, createdBy: actor.id, createdByName: actor.name || "", updatedByName: actor.name || "", createdAt: now, updatedAt: now };
  const ref = assetsCol().doc();
  await ref.set(doc);
  return toAsset(ref.id, doc);
}

async function updateAsset(schoolId, id, data, { actor }) {
  const fields = cleanAsset(data, { partial: true });
  if (!Object.keys(fields).length) throw invalid("Nothing to change.");
  const snap = await ownedAsset(schoolId, id);
  if (fields.tag !== undefined) await assertTagFree(schoolId, fields.tag, id);
  const updates = { ...fields, updatedAt: nowISO(), updatedByName: actor.name || "" };
  await assetsCol().doc(id).update(updates);
  return toAsset(id, { ...snap.data(), ...updates });
}

async function removeAsset(schoolId, id) {
  await ownedAsset(schoolId, id);
  await assetsCol().doc(id).delete();
  return { deleted: id };
}

// ── Store orders ─────────────────────────────────────────────────────────────

function toOrder(id, d, { forParent = false } = {}) {
  const o = {
    id,
    number: d.number || id.slice(-6).toUpperCase(),
    studentId: d.studentId || "", studentName: d.studentName || "", className: d.className || "",
    lines: (d.lines || []).map(l => ({
      itemId: l.itemId, name: l.name || "", variantLabel: l.variantLabel || "",
      price: money(l.price), qty: Number(l.qty || 0), lineTotal: money(l.lineTotal),
    })),
    total: money(d.total),
    status: d.status || "placed",
    paid: d.paid === true,
    paymentMode: d.paymentMode || "", paymentModeLabel: MODE_LABEL[d.paymentMode] || "",
    paidAt: d.paidAt || "",
    handedOverAt: d.handedOverAt || "",
    cancelledAt: d.cancelledAt || "", cancelReason: d.cancelReason || "", cancelledByParent: d.cancelledByParent === true,
    parentNote: d.parentNote || "",
    createdAt: d.createdAt || "",
  };
  if (!forParent) {
    Object.assign(o, {
      parentUid: d.parentUid || "", parentName: d.parentName || "", parentPhone: d.parentPhone || "",
      paidByName: d.paidByName || "", handedOverByName: d.handedOverByName || "", cancelledByName: d.cancelledByName || "",
    });
  }
  return o;
}

async function openOrders(schoolId) {
  const snap = await orders().where("schoolId", "==", schoolId).where("status", "==", "placed").get();
  return snap.docs.map(s => toOrder(s.id, s.data()));
}

/** itemId → quantity held by open (placed) orders. */
function heldBy(openList) {
  const held = {};
  for (const o of openList) for (const l of o.lines) held[l.itemId] = qtyOf((held[l.itemId] || 0) + l.qty);
  return held;
}

/**
 * What parents see: active items for sale, grouped by store group (or the
 * item's own name), with each variant's price and how many can still be
 * ordered. No stock counts beyond "available", no staff fields.
 */
async function storeCatalogue(schoolId) {
  const [all, open] = await Promise.all([listItems(schoolId, { includeInactive: false }), openOrders(schoolId)]);
  const held = heldBy(open);
  const groups = new Map();
  for (const i of all.filter(x => x.forSale && x.price > 0)) {
    const key = (i.storeGroup || i.name).toLowerCase();
    if (!groups.has(key)) {
      groups.set(key, { name: i.storeGroup || i.name, category: i.category, categoryLabel: i.categoryLabel, note: i.storeNote, variants: [] });
    }
    const g = groups.get(key);
    if (!g.note && i.storeNote) g.note = i.storeNote;
    g.variants.push({
      itemId: i.id,
      label: i.storeGroup ? (i.variantLabel || i.name) : i.variantLabel,
      price: i.price, unit: i.unit,
      available: Math.max(0, Math.floor(qtyOf(i.qty - (held[i.id] || 0)))),
    });
  }
  return [...groups.values()].sort((a, b) => a.categoryLabel.localeCompare(b.categoryLabel) || a.name.localeCompare(b.name));
}

function orderNumber() {
  const d = today().replace(/-/g, "").slice(2);
  return `${d}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

/**
 * A parent's order for one linked child (the route checks the link).
 * lines: [{ itemId, qty }]. Prices are read now and kept on the order.
 */
async function placeOrder(schoolId, { parent, child, lines, note }) {
  if (!Array.isArray(lines) || !lines.length) throw invalid("Add something to the order.");
  if (lines.length > MAX_LINES) throw invalid(`An order can have at most ${MAX_LINES} items.`);
  const want = new Map();
  for (const l of lines) {
    if (!l || !safeId(l.itemId)) throw invalid("Something in the order is no longer sold.");
    const q = Number(l.qty);
    if (!Number.isInteger(q) || q < 1) throw invalid("Each quantity must be a whole number from 1.");
    want.set(l.itemId, (want.get(l.itemId) || 0) + q);
  }
  for (const q of want.values()) if (q > MAX_LINE_QTY) throw invalid(`At most ${MAX_LINE_QTY} of one item per order.`);

  const mine = await orders().where("schoolId", "==", schoolId).where("parentUid", "==", parent.uid).get();
  if (mine.docs.filter(d => d.data().status === "placed").length >= MAX_OPEN_ORDERS) {
    throw new InventoryError("You already have several orders waiting. Collect or cancel one before ordering again.", 409, "TOO_MANY_OPEN");
  }

  return db.runTransaction(async tx => {
    const ids = [...want.keys()];
    const snaps = [];
    for (const id of ids) snaps.push(await tx.get(items().doc(id)));
    const openSnap = await tx.get(orders().where("schoolId", "==", schoolId).where("status", "==", "placed"));
    const held = heldBy(openSnap.docs.map(s => toOrder(s.id, s.data())));

    const outLines = [];
    snaps.forEach((snap, i) => {
      const id = ids[i];
      const d = snap.exists ? snap.data() : null;
      if (!d || d.schoolId !== schoolId || d.active === false || d.forSale !== true || !(money(d.price) > 0)) {
        throw new InventoryError("Something in the order is no longer sold. Refresh the store and try again.", 409, "NOT_FOR_SALE");
      }
      const name = d.storeGroup || d.name;
      const variantLabel = d.storeGroup ? (d.variantLabel || d.name) : (d.variantLabel || "");
      const available = Math.floor(qtyOf(qtyOf(d.qty) - (held[id] || 0)));
      const q = want.get(id);
      if (q > available) {
        const what = variantLabel ? `${name} (${variantLabel})` : name;
        throw new InventoryError(available > 0 ? `Only ${available} of ${what} left.` : `${what} is out of stock.`, 409, "SHORT");
      }
      const price = money(d.price);
      outLines.push({ itemId: id, name, variantLabel, price, qty: q, lineTotal: money(price * q) });
    });

    const now = nowISO();
    const doc = {
      schoolId, number: orderNumber(),
      parentUid: parent.uid, parentName: parent.name || "", parentPhone: parent.phone || "",
      studentId: child.studentId, studentName: child.studentName || "", className: child.className || "",
      lines: outLines, total: sumMoney(outLines, "lineTotal"),
      parentNote: text(note, 300),
      status: "placed", paid: false, paymentMode: "", paidAt: "", paidBy: "", paidByName: "",
      handedOverAt: "", handedOverBy: "", handedOverByName: "",
      cancelledAt: "", cancelReason: "", cancelledBy: "", cancelledByName: "", cancelledByParent: false,
      createdAt: now, updatedAt: now,
    };
    const ref = orders().doc();
    tx.set(ref, doc);
    return toOrder(ref.id, doc, { forParent: true });
  });
}

async function parentOrders(schoolId, parentUid) {
  const snap = await orders().where("schoolId", "==", schoolId).where("parentUid", "==", parentUid).get();
  return snap.docs.map(s => toOrder(s.id, s.data(), { forParent: true })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function parentCancel(schoolId, parentUid, id) {
  if (!safeId(id)) throw notFound("Order");
  return db.runTransaction(async tx => {
    const ref = orders().doc(id);
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || d.schoolId !== schoolId || d.parentUid !== parentUid) throw notFound("Order");
    if (d.status !== "placed") throw new InventoryError("This order can no longer be cancelled.", 409, "NOT_OPEN");
    if (d.paid) throw new InventoryError("This order is already paid. Ask the school office to cancel it.", 409, "PAID");
    const now = nowISO();
    const updates = { status: "cancelled", cancelledAt: now, cancelledByParent: true, cancelledBy: parentUid, cancelledByName: d.parentName || "", cancelReason: "Cancelled by parent", updatedAt: now };
    tx.update(ref, updates);
    return toOrder(id, { ...d, ...updates }, { forParent: true });
  });
}

async function listOrders(schoolId, { status } = {}) {
  let q = orders().where("schoolId", "==", schoolId);
  if (status) {
    if (!ORDER_STATUSES.includes(status)) throw invalid("Unknown order status.");
    q = q.where("status", "==", status);
  }
  const snap = await q.get();
  return snap.docs.map(s => toOrder(s.id, s.data())).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function orderTx(schoolId, id, fn) {
  if (!safeId(id)) throw notFound("Order");
  return db.runTransaction(async tx => {
    const ref = orders().doc(id);
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || d.schoolId !== schoolId) throw notFound("Order");
    return fn(tx, ref, d);
  });
}

async function markPaid(schoolId, id, paymentMode, { actor }) {
  if (!MODE_LABEL[paymentMode]) throw invalid("Choose how the parent paid.");
  return orderTx(schoolId, id, async (tx, ref, d) => {
    if (d.status === "cancelled") throw new InventoryError("This order was cancelled.", 409, "CANCELLED");
    if (d.paid) throw new InventoryError("This order is already marked paid.", 409, "ALREADY_PAID");
    const now = nowISO();
    const updates = { paid: true, paymentMode, paidAt: now, paidBy: actor.id, paidByName: actor.name || "", updatedAt: now };
    tx.update(ref, updates);
    return toOrder(id, { ...d, ...updates });
  });
}

async function markUnpaid(schoolId, id, { actor }) {
  return orderTx(schoolId, id, async (tx, ref, d) => {
    if (!d.paid) throw new InventoryError("This order is not marked paid.", 409, "NOT_PAID");
    const now = nowISO();
    const updates = { paid: false, paymentMode: "", paidAt: "", paidBy: "", paidByName: "", updatedAt: now, unpaidByName: actor.name || "" };
    tx.update(ref, updates);
    return toOrder(id, { ...d, ...updates });
  });
}

/** Hands the order over: takes each line off the shelf (one "sale" movement each). All or nothing. */
async function handOver(schoolId, id, { actor }) {
  if (!safeId(id)) throw notFound("Order");
  return db.runTransaction(async tx => {
    const ref = orders().doc(id);
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    if (!d || d.schoolId !== schoolId) throw notFound("Order");
    if (d.status !== "placed") throw new InventoryError(d.status === "cancelled" ? "This order was cancelled." : "This order was already handed over.", 409, "NOT_OPEN");

    const qtyById = new Map();
    for (const l of d.lines || []) qtyById.set(l.itemId, (qtyById.get(l.itemId) || 0) + Number(l.qty || 0));
    const ids = [...qtyById.keys()];
    const itemSnaps = [];
    for (const itemId of ids) itemSnaps.push(await tx.get(items().doc(itemId)));

    const updates = [];
    itemSnaps.forEach((s, i) => {
      const itemId = ids[i];
      const line = d.lines.find(l => l.itemId === itemId);
      const it = s.exists ? s.data() : null;
      const what = line.variantLabel ? `${line.name} (${line.variantLabel})` : line.name;
      if (!it || it.schoolId !== schoolId) throw new InventoryError(`${what} is no longer in Inventory, so it cannot be handed over.`, 409, "ITEM_GONE");
      const before = qtyOf(it.qty);
      const q = qtyById.get(itemId);
      if (q > before) throw new InventoryError(`Only ${before} of ${what} on the shelf. Add stock first.`, 409, "SHORT");
      updates.push({ itemId, it, before, after: qtyOf(before - q), q });
    });

    const now = nowISO();
    for (const u of updates) {
      tx.update(items().doc(u.itemId), { qty: u.after, updatedAt: now, updatedByName: actor.name || "" });
      tx.set(movements().doc(), movementDoc(schoolId, u.itemId, u.it, {
        type: "sale", change: -u.q, qtyAfter: u.after, orderId: id,
        note: `Store order ${d.number || id} for ${d.studentName || "a child"}`, actor, now,
      }));
    }
    const orderUpdates = { status: "handed_over", handedOverAt: now, handedOverBy: actor.id, handedOverByName: actor.name || "", updatedAt: now };
    tx.update(ref, orderUpdates);
    return toOrder(id, { ...d, ...orderUpdates });
  });
}

async function staffCancel(schoolId, id, reason, { actor }) {
  const why = text(reason, 200);
  if (!why) throw invalid("Give a reason; the parent sees it.");
  return orderTx(schoolId, id, async (tx, ref, d) => {
    if (d.status !== "placed") throw new InventoryError("Only an order that has not been handed over can be cancelled.", 409, "NOT_OPEN");
    if (d.paid) throw new InventoryError("This order is marked paid. Return the money and mark it unpaid first.", 409, "PAID");
    const now = nowISO();
    const updates = { status: "cancelled", cancelledAt: now, cancelReason: why, cancelledBy: actor.id, cancelledByName: actor.name || "", cancelledByParent: false, updatedAt: now };
    tx.update(ref, updates);
    return toOrder(id, { ...d, ...updates });
  });
}

// ── Overview ─────────────────────────────────────────────────────────────────

async function overview(schoolId) {
  const [all, assetList, open] = await Promise.all([listItems(schoolId), listAssets(schoolId), openOrders(schoolId)]);
  const active = all.filter(i => i.active);
  return {
    itemCount: active.length,
    lowCount: active.filter(i => i.low).length,
    outCount: active.filter(i => i.qty === 0).length,
    attentionCount: active.filter(i => i.low || i.qty === 0).length,
    forSaleCount: active.filter(i => i.forSale).length,
    assetCount: assetList.reduce((n, a) => n + (a.condition === "disposed" ? 0 : a.quantity), 0),
    assetsNeedingRepair: assetList.filter(a => a.condition === "needs_repair" || a.condition === "broken").length,
    openOrders: open.length,
    openUnpaidTotal: sumMoney(open.filter(o => !o.paid), "total"),
  };
}

module.exports = {
  ITEM_CATEGORIES, UNITS, ASSET_CATEGORIES, CONDITIONS, OUT_REASONS, PAYMENT_MODES, ORDER_STATUSES,
  MAX_LINES, MAX_LINE_QTY,
  InventoryError,
  listItems, getItem, createItem, updateItem, removeItem,
  recordMovement, listMovements,
  listAssets, createAsset, updateAsset, removeAsset,
  storeCatalogue, placeOrder, parentOrders, parentCancel,
  listOrders, markPaid, markUnpaid, handOver, staffCancel,
  overview,
};
