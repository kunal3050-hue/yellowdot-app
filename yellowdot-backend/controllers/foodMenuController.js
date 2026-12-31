/**
 * foodMenuController.js — Firestore-backed
 *
 * POST   /api/food-menu        — save a day's meal plan
 * GET    /api/food-menu        — fetch menus (date/branch filters)
 * PUT    /api/food-menu/:date  — replace all meals for a date
 * PUT    /api/food-menu/:date/meal — set, change or remove one meal
 * POST   /api/food-menu/copy   — copy days, filling only empty meals
 * DELETE /api/food-menu/:date  — delete all meals for a date
 *
 * Any staff member can read the menu. Changing it follows the role's
 * food_menu create / edit / delete, the same answers the screens use.
 */

const svc = require("../services/foodMenuService");
const { isBypassRole } = require("../config/permissionsBackend");

const DEFAULT_SCHOOL_ID = process.env.SCHOOL_ID || "yd-main";

const MEAL_ORDER = [
  "Breakfast", "Mid-Morning", "Roti Sabzi", "Dal Rice", "Milk", "Snacks",
];

const UNITS = ["pcs", "bowl", "cup", "glass", "plate", "packet"];
const MAX_DISH = 120;

const isDate = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)
  && !isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

function can(req, action) {
  if (isBypassRole(req.user?.role) || req.user?.roleMatrix?._bypass === true) return true;
  const level = req.user?.roleMatrix?.food_menu?.[action];
  return level === true || ["self", "team", "all"].includes(level);
}
const refuse = res => res.status(403).json({ success: false, code: "FORBIDDEN", message: "Your role cannot change the food menu." });

function resolveCtx(req) {
  return {
    schoolId:    req.user?.schoolId  || DEFAULT_SCHOOL_ID,
    centerId:    req.user?.centerId  || "",
    actorUserId: req.user?.userId    || "system",
  };
}

function logErr(route, e) { console.error(`[${route}]`, e.message); }

// ── POST /api/food-menu ───────────────────────────────────────────
// Body: { date, branch?, meals: [{ mealType, itemName, unitType }] }

async function saveMenu(req, res) {
  try {
    if (!can(req, "create")) return refuse(res);
    const { schoolId, centerId, actorUserId } = resolveCtx(req);
    const { date, branch = "Main", meals } = req.body;

    if (!date || !Array.isArray(meals) || meals.length === 0) {
      return res.status(400).json({ success: false, message: "date and meals[] are required." });
    }

    const valid = meals.filter(m => m.itemName && String(m.itemName).trim() !== "");
    if (valid.length === 0) {
      return res.status(400).json({ success: false, message: "At least one meal must have a food item." });
    }

    const created = await Promise.all(
      valid.map(m => svc.createMenu(
        { date, mealType: m.mealType || "", itemName: String(m.itemName).trim(), unitType: m.unitType || "pcs", branch },
        { schoolId, centerId, actorUserId }
      ))
    );

    res.json({
      success: true,
      message: `Menu for ${date} saved with ${created.length} item${created.length !== 1 ? "s" : ""}.`,
      count:   created.length,
    });
  } catch (e) {
    logErr("POST /api/food-menu", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── GET /api/food-menu?date=&branch= ─────────────────────────────

async function getMenus(req, res) {
  try {
    // The menu is one per school: parents see it, and days are replaced, school-wide.
    const { schoolId } = resolveCtx(req);
    const { date, branch } = req.query;
    const menus = await svc.getMenus({ date, branch, schoolId });

    // Sort: newest date first, then canonical meal order within date
    menus.sort((a, b) => {
      if (b.date !== a.date) return b.date.localeCompare(a.date);
      const ai = MEAL_ORDER.indexOf(a.mealType);
      const bi = MEAL_ORDER.indexOf(b.mealType);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });

    res.json(menus);
  } catch (e) {
    logErr("GET /api/food-menu", e);
    res.status(500).json({ error: "Failed to fetch menus.", details: e.message });
  }
}

// ── PUT /api/food-menu/:date ──────────────────────────────────────
// Replaces all rows for the given date with a fresh set.

async function updateMenu(req, res) {
  try {
    if (!can(req, "edit")) return refuse(res);
    const { schoolId, centerId, actorUserId } = resolveCtx(req);
    const { date } = req.params;
    const { branch = "Main", meals } = req.body;

    if (!date || !Array.isArray(meals) || meals.length === 0) {
      return res.status(400).json({ success: false, message: "date param and meals[] are required." });
    }

    const valid = meals.filter(m => m.itemName && String(m.itemName).trim() !== "");
    if (valid.length === 0) {
      return res.status(400).json({ success: false, message: "At least one meal must have a food item." });
    }

    const created = await svc.replaceDay(
      date,
      valid.map(m => ({ mealType: m.mealType || "", itemName: String(m.itemName).trim(), unitType: m.unitType || "pcs", branch })),
      { schoolId, centerId, actorUserId }
    );

    res.json({
      success: true,
      message: `Menu for ${date} updated with ${created.length} item${created.length !== 1 ? "s" : ""}.`,
      count:   created.length,
    });
  } catch (e) {
    logErr("PUT /api/food-menu/:date", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

// ── PUT /api/food-menu/:date/meal ─────────────────────────────────
// Body: { mealType, itemName, unitType }. An empty itemName removes the meal.

async function setMeal(req, res) {
  try {
    const { date } = req.params;
    const { mealType, unitType } = req.body || {};
    const itemName = String(req.body?.itemName ?? "").trim();
    if (!isDate(date) || !MEAL_ORDER.includes(mealType) || (itemName && !UNITS.includes(unitType)) || itemName.length > MAX_DISH) {
      return res.status(400).json({ success: false, message: "A valid date, meal, dish and unit are required." });
    }
    const { menu, denied } = await svc.setMeal({ date, mealType, itemName, unitType }, resolveCtx(req), action => can(req, action));
    if (denied) return refuse(res);
    res.json({ success: true, menu });
  } catch (e) {
    logErr("PUT /api/food-menu/:date/meal", e);
    res.status(500).json({ success: false, message: "Could not save the dish." });
  }
}

// ── POST /api/food-menu/copy ──────────────────────────────────────
// Body: { days: [{ from, to }] }, at most a week.

async function copyDays(req, res) {
  try {
    if (!can(req, "create")) return refuse(res);
    const days = req.body?.days;
    const ok = Array.isArray(days) && days.length > 0 && days.length <= 7
      && days.every(d => isDate(d?.from) && isDate(d?.to) && d.from !== d.to)
      && new Set(days.map(d => d.to)).size === days.length;
    if (!ok) return res.status(400).json({ success: false, message: "days must be 1 to 7 different days to fill." });
    const menus = await svc.copyDays(days, resolveCtx(req));
    res.json({ success: true, menus });
  } catch (e) {
    logErr("POST /api/food-menu/copy", e);
    res.status(500).json({ success: false, message: "Could not copy the menu." });
  }
}

// ── DELETE /api/food-menu/:date ───────────────────────────────────

async function deleteMenu(req, res) {
  try {
    if (!can(req, "delete")) return refuse(res);
    const { schoolId } = resolveCtx(req);
    const { date } = req.params;
    if (!date) return res.status(400).json({ success: false, message: "date param is required." });
    const result = await svc.deleteMenuByDate(date, { schoolId });
    res.json({ success: true, message: `Menu for ${date} deleted.`, ...result });
  } catch (e) {
    logErr("DELETE /api/food-menu/:date", e);
    res.status(500).json({ success: false, error: e.message });
  }
}

module.exports = { saveMenu, getMenus, updateMenu, setMeal, copyDays, deleteMenu };
