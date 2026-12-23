/**
 * inventoryRoutes.js — Inventory & School Store · staff API (desktop only)
 * ──────────────────────────────────────────────────────────────────
 *   GET    /api/inventory/meta                 — lists, units, what this person can do
 *   GET    /api/inventory/overview             — counts for the page header
 *   GET    /api/inventory/items                — every stock item
 *   GET    /api/inventory/items/export         — items as CSV                           (export)
 *   POST   /api/inventory/items                — add an item (with opening stock)       (create)
 *   PUT    /api/inventory/items/:id            — edit an item (not its qty)             (edit)
 *   DELETE /api/inventory/items/:id            — delete an item                         (delete)
 *   POST   /api/inventory/items/:id/stock-in   — { qty, supplier?, unitCost?, date?, note? }  (edit)
 *   POST   /api/inventory/items/:id/stock-out  — { qty, reason, date?, note? }               (edit)
 *   POST   /api/inventory/items/:id/count      — { qty, note }  a stock count                (edit)
 *   GET    /api/inventory/movements            — history (?itemId, from, to, type)
 *   GET    /api/inventory/movements/export     — history as CSV                         (export)
 *   GET    /api/inventory/assets               — the asset register
 *   GET    /api/inventory/assets/export        — the register as CSV                    (export)
 *   POST   /api/inventory/assets               — add an asset                           (create)
 *   PUT    /api/inventory/assets/:id           — edit an asset                          (edit)
 *   DELETE /api/inventory/assets/:id           — delete an asset                        (delete)
 *   GET    /api/inventory/orders               — store orders (?status)
 *   POST   /api/inventory/orders/:id/paid      — { paymentMode } paid at the office      (edit)
 *   POST   /api/inventory/orders/:id/unpaid    — undo "paid"                             (edit)
 *   POST   /api/inventory/orders/:id/hand-over — handed over; takes stock off the shelf  (edit)
 *   POST   /api/inventory/orders/:id/cancel    — { reason }                              (edit)
 *
 * Every route needs a staff account holding the "inventory" page
 * (inventory.view: admin, center_owner, center_admin). Each write also checks
 * its action on the role's inventory module. Parents use /api/parent/store
 * (parentRoutes.js). Every lookup is school-scoped.
 */

const express = require("express");
const router  = express.Router();
const { authenticate, authorizeRoute, blockUnknown, staffOnly } = require("../middleware/authMiddleware");
const { isBypassRole } = require("../config/permissionsBackend");
const svc = require("../services/inventoryService");
const { toCsv } = require("../services/reportCenterService");

router.use("/api/inventory", authenticate, blockUnknown, staffOnly, authorizeRoute("inventory"));

const MODULE = "inventory";
const bypass = req => isBypassRole(req.user.role) || req.user.roleMatrix?._bypass === true;
const can = (req, action) => bypass(req) || req.user.roleMatrix?.[MODULE]?.[action] === true;

const WORDS = {
  create: "add items or assets", edit: "change stock, items, assets or orders",
  delete: "delete items or assets", export: "download inventory",
};
function need(req, action) {
  if (!can(req, action)) throw new svc.InventoryError(`Your role cannot ${WORDS[action]}.`, 403, "FORBIDDEN");
}

const actorOf = req => ({ id: req.user.accountId || req.user.userId || "system", name: req.user.name || "" });
const str = v => (typeof v === "string" ? v : undefined);

const handle = (where, fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    if (e && e.name === "InventoryError") return res.status(e.status).json({ success: false, error: e.message, code: e.code });
    console.error(`[${where}]`, e?.message);
    res.status(500).json({ success: false, error: "Could not complete the request. Please try again." });
  }
};

function sendCsv(res, name, rows, cols) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(toCsv(rows, cols));
}

const school = req => req.user.schoolId;

// ── Meta ─────────────────────────────────────────────────────────────────────

router.get("/api/inventory/meta", handle("GET inventory/meta", req => ({
  success: true,
  itemCategories: svc.ITEM_CATEGORIES,
  units: svc.UNITS,
  assetCategories: svc.ASSET_CATEGORIES,
  conditions: svc.CONDITIONS,
  outReasons: svc.OUT_REASONS,
  paymentModes: svc.PAYMENT_MODES,
  can: Object.fromEntries(["create", "edit", "delete", "export"].map(a => [a, can(req, a)])),
})));

router.get("/api/inventory/overview", handle("GET inventory/overview", async req => ({
  success: true, overview: await svc.overview(school(req)),
})));

// ── Items ────────────────────────────────────────────────────────────────────

router.get("/api/inventory/items/export", handle("GET inventory/items/export", async (req, res) => {
  need(req, "export");
  const rows = (await svc.listItems(school(req))).map(i => ({
    ...i, active: i.active ? "Yes" : "No", forSale: i.forSale ? "Yes" : "No", low: i.low ? "Yes" : "",
  }));
  sendCsv(res, "inventory-items.csv", rows, [
    ["name", "Item"], ["variantLabel", "Variant"], ["categoryLabel", "Category"], ["qty", "In stock"], ["unit", "Unit"],
    ["reorderLevel", "Reorder at"], ["low", "Low"], ["location", "Location"], ["forSale", "In store"], ["price", "Price (₹)"],
    ["storeGroup", "Store group"], ["active", "Active"], ["note", "Note"],
  ]);
}));

router.get("/api/inventory/items", handle("GET inventory/items", async req => ({
  success: true, items: await svc.listItems(school(req)),
})));

router.post("/api/inventory/items", handle("POST inventory/items", async (req, res) => {
  need(req, "create");
  const item = await svc.createItem(school(req), req.body || {}, { actor: actorOf(req) });
  res.status(201);
  return { success: true, item };
}));

router.put("/api/inventory/items/:id", handle("PUT inventory/item", async req => {
  need(req, "edit");
  return { success: true, item: await svc.updateItem(school(req), req.params.id, req.body || {}, { actor: actorOf(req) }) };
}));

router.delete("/api/inventory/items/:id", handle("DELETE inventory/item", async req => {
  need(req, "delete");
  return { success: true, ...(await svc.removeItem(school(req), req.params.id)) };
}));

for (const [path, type] of [["stock-in", "in"], ["stock-out", "out"], ["count", "adjust"]]) {
  router.post(`/api/inventory/items/:id/${path}`, handle(`POST inventory/${path}`, async req => {
    need(req, "edit");
    return { success: true, item: await svc.recordMovement(school(req), req.params.id, type, req.body || {}, { actor: actorOf(req) }) };
  }));
}

// ── Movements ────────────────────────────────────────────────────────────────

const movementArgs = req => ({ itemId: str(req.query.itemId), from: str(req.query.from), to: str(req.query.to), type: str(req.query.type) });

router.get("/api/inventory/movements/export", handle("GET inventory/movements/export", async (req, res) => {
  need(req, "export");
  const TYPE = { in: "Stock in", out: "Stock out", adjust: "Stock count", sale: "Store sale" };
  const rows = (await svc.listMovements(school(req), movementArgs(req))).map(m => ({ ...m, type: TYPE[m.type] || m.type }));
  sendCsv(res, "stock-history.csv", rows, [
    ["date", "Date"], ["itemName", "Item"], ["variantLabel", "Variant"], ["type", "Change"], ["change", "Qty"], ["qtyAfter", "Stock after"],
    ["unit", "Unit"], ["reasonLabel", "Reason"], ["supplier", "Supplier"], ["unitCost", "Unit cost (₹)"], ["note", "Note"], ["byName", "By"],
  ]);
}));

router.get("/api/inventory/movements", handle("GET inventory/movements", async req => ({
  success: true, movements: await svc.listMovements(school(req), movementArgs(req)),
})));

// ── Assets ───────────────────────────────────────────────────────────────────

router.get("/api/inventory/assets/export", handle("GET inventory/assets/export", async (req, res) => {
  need(req, "export");
  sendCsv(res, "asset-register.csv", await svc.listAssets(school(req)), [
    ["tag", "Tag"], ["name", "Asset"], ["categoryLabel", "Category"], ["quantity", "Qty"], ["location", "Location"],
    ["conditionLabel", "Condition"], ["purchaseDate", "Bought on"], ["purchasePrice", "Price (₹)"], ["supplier", "Supplier"],
    ["warrantyUntil", "Warranty until"], ["note", "Note"],
  ]);
}));

router.get("/api/inventory/assets", handle("GET inventory/assets", async req => ({
  success: true, assets: await svc.listAssets(school(req)),
})));

router.post("/api/inventory/assets", handle("POST inventory/assets", async (req, res) => {
  need(req, "create");
  const asset = await svc.createAsset(school(req), req.body || {}, { actor: actorOf(req) });
  res.status(201);
  return { success: true, asset };
}));

router.put("/api/inventory/assets/:id", handle("PUT inventory/asset", async req => {
  need(req, "edit");
  return { success: true, asset: await svc.updateAsset(school(req), req.params.id, req.body || {}, { actor: actorOf(req) }) };
}));

router.delete("/api/inventory/assets/:id", handle("DELETE inventory/asset", async req => {
  need(req, "delete");
  return { success: true, ...(await svc.removeAsset(school(req), req.params.id)) };
}));

// ── Store orders ─────────────────────────────────────────────────────────────

router.get("/api/inventory/orders", handle("GET inventory/orders", async req => ({
  success: true, orders: await svc.listOrders(school(req), { status: str(req.query.status) }),
})));

router.post("/api/inventory/orders/:id/paid", handle("POST order paid", async req => {
  need(req, "edit");
  return { success: true, order: await svc.markPaid(school(req), req.params.id, req.body?.paymentMode, { actor: actorOf(req) }) };
}));

router.post("/api/inventory/orders/:id/unpaid", handle("POST order unpaid", async req => {
  need(req, "edit");
  return { success: true, order: await svc.markUnpaid(school(req), req.params.id, { actor: actorOf(req) }) };
}));

router.post("/api/inventory/orders/:id/hand-over", handle("POST order hand-over", async req => {
  need(req, "edit");
  return { success: true, order: await svc.handOver(school(req), req.params.id, { actor: actorOf(req) }) };
}));

router.post("/api/inventory/orders/:id/cancel", handle("POST order cancel", async req => {
  need(req, "edit");
  return { success: true, order: await svc.staffCancel(school(req), req.params.id, req.body?.reason, { actor: actorOf(req) }) };
}));

module.exports = router;
