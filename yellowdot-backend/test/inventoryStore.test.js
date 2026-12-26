/**
 * inventoryStore.test.js — Inventory & School Store
 *
 * Staff (owners/admins) keep stock items, an asset register and the store's
 * orders. Every stock change is a movement; stock never goes below zero.
 * Parents order for a linked child and pay at school; open orders hold their
 * quantity back, and handing an order over takes it off the shelf. Everything
 * is school-scoped.
 *
 * The real guards run; only `authenticate` is replaced, so a test header
 * picks the caller.
 */
const test    = require("node:test");
const assert  = require("node:assert");
const path    = require("node:path");
const express = require("express");

const db = require("../firebaseAdmin").db;
const { createFakeFirestore } = require("./helpers/fakeFirestore");
const fake = createFakeFirestore();
db.collection = fake.collection;
db.runTransaction = fake.runTransaction;
db.batch = fake.batch;

function stub(rel, exports) {
  const file = require.resolve(path.join(__dirname, "..", rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

const PAGE = ["inventory"];
const OWNER_M  = { inventory: { view: true, create: true, edit: true, delete: true, export: true } };
const CADMIN_M = { inventory: { view: true, create: true, edit: true, delete: false, export: true } };

const CALLERS = {
  owner:   { userId: "o1", name: "Omar",    role: "center_owner", schoolId: "S1", permissions: PAGE, roleMatrix: OWNER_M },
  cadmin:  { userId: "c1", name: "Chandra", role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: CADMIN_M },
  viewer:  { userId: "v1", name: "Vee",     role: "center_admin", schoolId: "S1", permissions: PAGE, roleMatrix: { inventory: { view: true } } },
  teacher: { userId: "t1", name: "Tara",    role: "teacher",      schoolId: "S1", permissions: ["attendance"], roleMatrix: {} },
  other:   { userId: "x1", name: "Xavier",  role: "center_owner", schoolId: "S2", permissions: PAGE, roleMatrix: OWNER_M },
  parent:  { userId: "p1", name: "Pam",     role: "parent",       schoolId: "S1" },
  parent2: { userId: "p2", name: "Raj",     role: "parent",       schoolId: "S1" },
};

const realAuth = require("../middleware/authMiddleware");
stub("middleware/authMiddleware.js", {
  ...realAuth,
  authenticate: (req, _res, next) => { req.user = { ...CALLERS[req.headers["x-test-user"]] }; next(); },
});

// Parent profiles: p1 has child k1, p2 has child k2.
const PARENTS = {
  p1: { uid: "p1", schoolId: "S1", name: "Pam", phone: "900", studentIds: ["k1"] },
  p2: { uid: "p2", schoolId: "S1", name: "Raj", phone: "901", studentIds: ["k2"] },
};
const realParent = require("../services/parentProfileService");
stub("services/parentProfileService.js", { ...realParent, getOrCreateParent: async u => PARENTS[u.userId] || null });
fake.seed("students", "k1", { studentId: "k1", studentName: "Kiara", class: "Nursery", schoolId: "S1" });
fake.seed("students", "k2", { studentId: "k2", studentName: "Kabir", class: "Playgroup", schoolId: "S1" });
fake.seed("students", "k9", { studentId: "k9", studentName: "Other", class: "X", schoolId: "S1" });

// Staff alerts have their own tests (staffNotifications.test.js); here we only
// check that placing an order asks for one.
const alerts = [];
const realStaffNotif = require("../services/staffNotificationService");
stub("services/staffNotificationService.js", {
  ...realStaffNotif,
  storeOrderPlaced: async (order, opts) => { alerts.push({ order, opts }); return []; },
});

const app = express();
app.use(express.json());
app.use(require("../routes/inventoryRoutes"));
app.use(require("../routes/parentRoutes"));

let base, server;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; r(); }); }));
test.after(() => server.close());

async function call(who, method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { "x-test-user": who, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get("content-type") || "";
  return { status: res.status, body: type.includes("json") ? await res.json() : await res.text() };
}

const item = (over = {}) => ({ name: "Crayons", category: "art", unit: "box", qty: 10, reorderLevel: 3, ...over });

test("teachers, parents and other staff are kept out; a viewer cannot add", async () => {
  assert.equal((await call("teacher", "GET", "/api/inventory/items")).status, 403);
  assert.equal((await call("parent", "GET", "/api/inventory/items")).status, 403);
  const v = await call("viewer", "POST", "/api/inventory/items", item());
  assert.equal(v.status, 403);
  assert.equal(v.body.code, "FORBIDDEN");
  assert.equal((await call("teacher", "GET", "/api/parent/store")).status, 403, "staff are not parents");
});

test("meta tells each person what they can do", async () => {
  const o = await call("owner", "GET", "/api/inventory/meta");
  assert.equal(o.body.can.delete, true);
  const c = await call("cadmin", "GET", "/api/inventory/meta");
  assert.equal(c.body.can.delete, false);
  assert.equal(c.body.can.edit, true);
  assert.ok(o.body.itemCategories.find(x => x.id === "uniform"));
});

test("opening stock is recorded as a movement; qty cannot be edited directly", async () => {
  const r = await call("owner", "POST", "/api/inventory/items", item());
  assert.equal(r.status, 201);
  assert.equal(r.body.item.qty, 10);
  const id = r.body.item.id;
  const hist = await call("owner", "GET", `/api/inventory/movements?itemId=${id}`);
  assert.equal(hist.body.movements.length, 1);
  assert.equal(hist.body.movements[0].type, "in");
  const e = await call("owner", "PUT", `/api/inventory/items/${id}`, { qty: 99 });
  assert.equal(e.status, 400);
});

test("stock in, out and count move qty and never go below zero", async () => {
  const id = (await call("owner", "POST", "/api/inventory/items", item({ name: "Glue", qty: 5, reorderLevel: 2 }))).body.item.id;
  let r = await call("cadmin", "POST", `/api/inventory/items/${id}/stock-in`, { qty: 3, supplier: "Shop", unitCost: "40" });
  assert.equal(r.body.item.qty, 8);
  r = await call("cadmin", "POST", `/api/inventory/items/${id}/stock-out`, { qty: 9, reason: "used" });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, "SHORT");
  r = await call("cadmin", "POST", `/api/inventory/items/${id}/stock-out`, { qty: 6, reason: "used" });
  assert.equal(r.body.item.qty, 2);
  assert.equal(r.body.item.low, true, "at the reorder level counts as low");
  r = await call("cadmin", "POST", `/api/inventory/items/${id}/stock-out`, { qty: 1 });
  assert.equal(r.status, 400, "stock out needs a reason");
  r = await call("cadmin", "POST", `/api/inventory/items/${id}/count`, { qty: 4 });
  assert.equal(r.status, 400, "a count needs a note");
  r = await call("cadmin", "POST", `/api/inventory/items/${id}/count`, { qty: 4, note: "monthly count" });
  assert.equal(r.body.item.qty, 4);
  const hist = (await call("owner", "GET", `/api/inventory/movements?itemId=${id}`)).body.movements;
  assert.deepEqual(hist.map(m => m.type).sort(), ["adjust", "in", "in", "out"]);
  assert.equal(hist.find(m => m.type === "adjust").change, 2);
});

test("bad item input is refused; selling needs a price", async () => {
  for (const bad of [item({ name: "" }), item({ category: "snacks" }), item({ qty: -1 }), item({ qty: 1.234 }), item({ forSale: true, price: 0 })]) {
    const r = await call("owner", "POST", "/api/inventory/items", bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
});

test("another school's item is not found", async () => {
  const id = (await call("owner", "POST", "/api/inventory/items", item({ name: "Paper" }))).body.item.id;
  assert.equal((await call("other", "PUT", `/api/inventory/items/${id}`, { name: "Mine" })).status, 404);
  assert.equal((await call("other", "POST", `/api/inventory/items/${id}/stock-out`, { qty: 1, reason: "lost" })).status, 404);
  assert.equal((await call("other", "GET", "/api/inventory/items")).body.items.length, 0);
});

test("assets: add, unique tag, edit condition, center admin cannot delete", async () => {
  const a = await call("cadmin", "POST", "/api/inventory/assets", { name: "Kids chair", category: "furniture", quantity: 20, tag: "F-001", condition: "good", purchasePrice: "850" });
  assert.equal(a.status, 201);
  assert.equal(a.body.asset.quantity, 20);
  const dup = await call("owner", "POST", "/api/inventory/assets", { name: "Table", category: "furniture", tag: "F-001" });
  assert.equal(dup.status, 409);
  const e = await call("cadmin", "PUT", `/api/inventory/assets/${a.body.asset.id}`, { condition: "needs_repair" });
  assert.equal(e.body.asset.conditionLabel, "Needs repair");
  assert.equal((await call("cadmin", "DELETE", `/api/inventory/assets/${a.body.asset.id}`)).status, 403);
  assert.equal((await call("owner", "DELETE", `/api/inventory/assets/${a.body.asset.id}`)).status, 200);
  const bad = await call("owner", "POST", "/api/inventory/assets", { name: "X", category: "furniture", purchaseDate: "2999-01-01" });
  assert.equal(bad.status, 400);
});

test("store: parents see items for sale grouped by size, with what is left to order", async () => {
  const s4 = (await call("owner", "POST", "/api/inventory/items", item({ name: "T-shirt S4", category: "uniform", unit: "pcs", qty: 3, forSale: true, price: 350, storeGroup: "School T-shirt", variantLabel: "Size 4" }))).body.item;
  const s5 = (await call("owner", "POST", "/api/inventory/items", item({ name: "T-shirt S5", category: "uniform", unit: "pcs", qty: 1, forSale: true, price: 375, storeGroup: "School T-shirt", variantLabel: "Size 5" }))).body.item;
  await call("owner", "POST", "/api/inventory/items", item({ name: "Hidden", forSale: true, price: 10, active: false }));
  const store = await call("parent", "GET", "/api/parent/store");
  assert.equal(store.status, 200);
  const tee = store.body.groups.find(g => g.name === "School T-shirt");
  assert.deepEqual(tee.variants.map(v => [v.label, v.price, v.available]), [["Size 4", 350, 3], ["Size 5", 375, 1]]);
  assert.ok(!store.body.groups.find(g => g.name === "Hidden"), "switched-off items are not sold");
  assert.ok(!store.body.groups.find(g => g.name === "Crayons"), "items not for sale are not shown");

  // Order for someone else's child: refused.
  const notMine = await call("parent", "POST", "/api/parent/store/orders", { studentId: "k9", lines: [{ itemId: s4.id, qty: 1 }] });
  assert.equal(notMine.status, 404);

  const o = await call("parent", "POST", "/api/parent/store/orders", { studentId: "k1", lines: [{ itemId: s4.id, qty: 2 }, { itemId: s5.id, qty: 1 }] });
  assert.equal(o.status, 201);
  assert.equal(o.body.order.total, 1075);
  assert.equal(o.body.order.status, "placed");
  assert.equal(o.body.order.parentName, undefined, "parents get no staff fields");
  const alert = alerts.find(a => a.order.id === o.body.order.id);
  assert.ok(alert, "the store's staff are told about the order");
  assert.equal(alert.opts.schoolId, "S1");
  assert.equal(alert.order.parentName, "Pam");
  assert.equal(alert.order.studentName, "Kiara");

  // The open order holds stock: another parent can order only what is left.
  const after = (await call("parent2", "GET", "/api/parent/store")).body.groups.find(g => g.name === "School T-shirt");
  assert.deepEqual(after.variants.map(v => v.available), [1, 0]);
  const short = await call("parent2", "POST", "/api/parent/store/orders", { studentId: "k2", lines: [{ itemId: s5.id, qty: 1 }] });
  assert.equal(short.status, 409);
  assert.ok(!alerts.some(a => a.order.studentName === "Kabir"), "a refused order tells nobody");
  assert.match(short.body.error, /out of stock/);

  // Shelf qty is untouched until hand-over.
  assert.equal((await call("owner", "GET", "/api/inventory/items")).body.items.find(i => i.id === s4.id).qty, 3);

  // Office: paid, then handed over → stock leaves the shelf with sale movements.
  const oid = o.body.order.id;
  assert.equal((await call("owner", "POST", `/api/inventory/orders/${oid}/paid`, { paymentMode: "bitcoin" })).status, 400);
  const paid = await call("cadmin", "POST", `/api/inventory/orders/${oid}/paid`, { paymentMode: "upi" });
  assert.equal(paid.body.order.paid, true);
  assert.equal((await call("parent", "POST", `/api/parent/store/orders/${oid}/cancel`)).status, 409, "a paid order is cancelled by the office");
  const ho = await call("cadmin", "POST", `/api/inventory/orders/${oid}/hand-over`);
  assert.equal(ho.status, 200);
  assert.equal(ho.body.order.status, "handed_over");
  const items = (await call("owner", "GET", "/api/inventory/items")).body.items;
  assert.equal(items.find(i => i.id === s4.id).qty, 1);
  assert.equal(items.find(i => i.id === s5.id).qty, 0);
  const sales = (await call("owner", "GET", "/api/inventory/movements?type=sale")).body.movements;
  assert.equal(sales.length, 2);
  assert.equal((await call("cadmin", "POST", `/api/inventory/orders/${oid}/hand-over`)).status, 409, "only once");

  const mine = await call("parent", "GET", "/api/parent/store/orders");
  assert.equal(mine.body.orders[0].status, "handed_over");
  assert.equal((await call("parent2", "GET", "/api/parent/store/orders")).body.orders.length, 0);
});

test("store: cancelling, and hand-over refused when the shelf is short", async () => {
  const pen = (await call("owner", "POST", "/api/inventory/items", item({ name: "Pencil kit", category: "kits", unit: "set", qty: 2, forSale: true, price: 120.5 }))).body.item;
  const o1 = (await call("parent", "POST", "/api/parent/store/orders", { studentId: "k1", lines: [{ itemId: pen.id, qty: 2 }] })).body.order;
  assert.equal(o1.total, 241);
  // Parent2 cannot cancel parent1's order; parent1 can while unpaid.
  assert.equal((await call("parent2", "POST", `/api/parent/store/orders/${o1.id}/cancel`)).status, 404);
  const c = await call("parent", "POST", `/api/parent/store/orders/${o1.id}/cancel`);
  assert.equal(c.body.order.status, "cancelled");
  assert.equal(c.body.order.cancelledByParent, true);

  const o2 = (await call("parent2", "POST", "/api/parent/store/orders", { studentId: "k2", lines: [{ itemId: pen.id, qty: 2 }] })).body.order;
  await call("owner", "POST", `/api/inventory/items/${pen.id}/stock-out`, { qty: 1, reason: "damaged" });
  const ho = await call("owner", "POST", `/api/inventory/orders/${o2.id}/hand-over`);
  assert.equal(ho.status, 409);
  assert.equal(ho.body.code, "SHORT");
  assert.equal((await call("owner", "POST", `/api/inventory/orders/${o2.id}/cancel`, {})).status, 400, "the office gives a reason");
  const sc = await call("owner", "POST", `/api/inventory/orders/${o2.id}/cancel`, { reason: "Out of stock" });
  assert.equal(sc.body.order.cancelReason, "Out of stock");
  assert.equal((await call("other", "POST", `/api/inventory/orders/${o2.id}/cancel`, { reason: "x" })).status, 404);

  // An item in an open order cannot be deleted.
  const o3 = (await call("parent", "POST", "/api/parent/store/orders", { studentId: "k1", lines: [{ itemId: pen.id, qty: 1 }] })).body.order;
  assert.equal((await call("owner", "DELETE", `/api/inventory/items/${pen.id}`)).status, 409);
  await call("parent", "POST", `/api/parent/store/orders/${o3.id}/cancel`);
  assert.equal((await call("owner", "DELETE", `/api/inventory/items/${pen.id}`)).status, 200);
});

test("bad orders are refused", async () => {
  const bag = (await call("owner", "POST", "/api/inventory/items", item({ name: "Bag", category: "kits", unit: "pcs", qty: 100, forSale: true, price: 500 }))).body.item;
  for (const lines of [[], [{ itemId: bag.id, qty: 0 }], [{ itemId: bag.id, qty: 1.5 }], [{ itemId: bag.id, qty: 21 }], [{ itemId: "nope", qty: 1 }]]) {
    const r = await call("parent", "POST", "/api/parent/store/orders", { studentId: "k1", lines });
    assert.ok(r.status === 400 || r.status === 409, JSON.stringify(lines));
  }
});

test("overview counts low stock, repairs and open orders", async () => {
  const o = await call("owner", "GET", "/api/inventory/overview");
  assert.equal(o.status, 200);
  assert.ok(o.body.overview.itemCount > 0);
  assert.ok(o.body.overview.lowCount >= 1);
  const csv = await call("cadmin", "GET", "/api/inventory/items/export");
  assert.equal(csv.status, 200);
  assert.match(csv.body, /Item,Variant,Category/);
  assert.equal((await call("viewer", "GET", "/api/inventory/items/export")).status, 403);
});
