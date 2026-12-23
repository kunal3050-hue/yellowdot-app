/**
 * dailyCare.js — Module Registry: attendance and the daily care loop
 * PLATFORM ARCHITECTURE §5
 */
import { defineModule } from "../defineModule.js";

/**
 * Student attendance, kept from the Gate Register.
 *
 * Still the `attendance` module underneath: the capability, the routeKey and
 * the register in Firestore are unchanged, so no role needs a new grant. Only
 * the separate roll-call screen is gone; /attendance redirects here.
 */
export const attendanceModule = defineModule({
  id: "attendance",
  label: "Gate Register",
  icon: "UserCheck",
  category: "presence_safety",
  capability: "attendance.view",
  featureFlag: "ATTENDANCE",
  actions: ["view", "mark", "edit", "export"],
  keywords: ["attendance", "present", "absent", "roll call", "check in", "gate", "register"],
  surfaces: { care: { order: 10, roles: { teacher: 10, reception: 30 } } },
  routes: [
    // Old address, now a redirect. Saved role documents still name it.
    { path: "/attendance", routeKey: "attendance", capability: "attendance.view" },
    {
      path: "/child-presence", routeKey: "attendance", label: "Gate Register", icon: "UserCheck",
      nav: [{ category: "presence_safety", order: 20 }],
      grid: { section: "attendance", label: "Gate Register", icon: "DoorOpen",
              description: "Check children in and out, and keep the day's attendance." },
    },
    // One-off migration utility — intentionally unlisted in every nav surface.
    { path: "/pickup-migration", routeKey: "attendance", capability: "attendance.edit" },
  ],
});

export const napTrackerModule = defineModule({
  id: "nap_tracking",
  label: "Nap Tracker",
  icon: "Moon",
  category: "daily_ops",
  capability: "nap_tracking.view",
  featureFlag: "DAILY_CARE",
  actions: ["view", "mark", "edit"],
  keywords: ["nap", "sleep", "rest", "bedtime"],
  // C4, Care experience review (2026-07-31): had no surfaces.care entry at
  // all, so it was absent from the Modules grid for every role — the other
  // half of C3's "daily-care routine is invisible" finding. Teacher holds
  // mark/edit here (rbacConfig.js), unlike Food Menu below, so this is a
  // genuine do-the-work destination for them, not a browse-only screen.
  surfaces: { care: { order: 15, roles: { teacher: 15 } } },
  routes: [
    {
      path: "/nap-tracker", routeKey: "nap-tracker", label: "Nap Tracker", icon: "Moon",
      nav: [{ category: "daily_ops", order: 10 }],
      grid: { section: "daily_care", label: "Nap Tracker", icon: "Moon",
              description: "Log sleep schedules and nap times." },
    },
  ],
});

export const foodMenuModule = defineModule({
  id: "food_menu",
  label: "Food Menu",
  icon: "Utensils",
  category: "daily_ops",
  capability: "food_menu.view",
  featureFlag: "DAILY_CARE",
  actions: ["view", "create", "edit", "delete"],
  keywords: ["food", "menu", "meal", "lunch", "breakfast", "snack", "diet"],
  // Deliberately excluded from surfaces.care at C4 (Care experience review,
  // 2026-07-31) — Teacher holds food_menu.view but not .create, so it read as
  // browse-only, not a work destination. Re-added 2026-08-17 on explicit
  // request to make the full Daily Ops set reachable from Staff mobile.
  surfaces: { care: { order: 18, roles: { teacher: 18 } } },
  routes: [
    {
      path: "/food-menu", routeKey: "food-menu", label: "Food Menu", icon: "Utensils",
      nav: [{ category: "daily_ops", order: 20 }],
      grid: { section: "daily_care", label: "Food Menu", icon: "Utensils",
              description: "Plan daily and weekly meal menus." },
    },
  ],
});

/**
 * Consumption logging. Shares the "food_menu" permission module in rbacConfig
 * (MODULE_ROUTE_MAP maps food_menu → ["food-menu", "food-consumption"]), so its
 * capability deliberately points at food_menu rather than inventing a new one
 * the Roles UI has no switch for.
 */
export const foodConsumptionModule = defineModule({
  id: "food_consumption",
  label: "Consumption Log",
  icon: "ClipboardList",
  category: "daily_ops",
  capability: "food_menu.view",
  featureFlag: "DAILY_CARE",
  actions: ["view", "mark", "edit"],
  keywords: ["consumption", "ate", "food log", "intake", "meal log"],
  // C4 (see napTrackerModule above). Shares food_menu's capability but is
  // Teacher's actual daily task, distinct from browsing the menu itself
  // (foodMenuModule above, re-added to surfaces.care 2026-08-17).
  surfaces: { care: { order: 25, roles: { teacher: 25 } } },
  routes: [
    {
      path: "/food-consumption", routeKey: "food-consumption", label: "Consumption Log", icon: "ClipboardList",
      capability: "food_menu.view",
      nav: [{ category: "daily_ops", order: 30 }],
      grid: { section: "daily_care", label: "Food Consumption", icon: "ClipboardList",
              description: "Record what each child ate today." },
    },
  ],
});

/**
 * Care & Hygiene — labelled "Daily Care" wherever it sits near the Care tab,
 * per the accepted naming tradeoff in ACTION_CENTER_ARCHITECTURE_PLAN §7.
 */
export const careHygieneModule = defineModule({
  id: "care_hygiene",
  label: "Care & Hygiene",
  icon: "Heart",
  category: "daily_ops",
  capability: "care_hygiene.view",
  featureFlag: "DAILY_CARE",
  actions: ["view", "mark", "edit"],
  keywords: ["care", "hygiene", "diaper", "nappy", "water", "cleanliness"],
  surfaces: { care: { order: 20, roles: { teacher: 20 } } },
  routes: [
    {
      path: "/care-hygiene", routeKey: "care-hygiene", label: "Care & Hygiene", icon: "Heart",
      nav: [{ category: "daily_ops", order: 40 }],
      grid: { section: "daily_care", label: "Care & Hygiene", icon: "Heart",
              description: "Log diaper changes and hygiene routines." },
    },
  ],
});

/**
 * Medication Log — parents ask the school to give a medicine, staff record
 * each dose as given or not. Its own permission module: a dose record is a
 * consent trail, not a hygiene entry.
 */

/**
 * Transport — van routes (stops in order, which child gets on where) and the
 * trips run on them. The attendant runs a trip on the staff phone, which sends
 * its GPS position and marks each child on and off; parents get a push for
 * each and see the van on a map (/parent-transport). Admins set routes up on
 * a computer.
 */
export const transportModule = defineModule({
  id: "transport",
  label: "Transport",
  icon: "Bus",
  category: "daily_ops",
  capability: "transport.view",
  actions: ["view", "create", "edit", "delete", "mark"],
  keywords: ["transport", "van", "bus", "route", "stop", "driver", "pickup van", "school bus", "gps", "tracking"],
  surfaces: { care: { order: 24, roles: { teacher: 24, reception: 34, admin: 64 } } },
  routes: [
    {
      path: "/transport", routeKey: "transport", label: "Transport", icon: "Bus",
      nav: [{ category: "daily_ops", order: 47 }],
      grid: { section: "daily_care", label: "Transport", icon: "Bus",
              description: "Van routes and stops, and trips with the van's live location for parents." },
    },
  ],
});
export const medicationModule = defineModule({
  id: "medication",
  label: "Medication Log",
  icon: "Pill",
  category: "daily_ops",
  capability: "medication.view",
  featureFlag: "DAILY_CARE",
  actions: ["view", "mark", "edit"],
  keywords: ["medication", "medicine", "dose", "tablet", "syrup", "prescription", "fever"],
  surfaces: { care: { order: 22, roles: { teacher: 22 } } },
  routes: [
    {
      path: "/medication", routeKey: "medication", label: "Medication Log", icon: "Pill",
      nav: [{ category: "daily_ops", order: 45 }],
      grid: { section: "daily_care", label: "Medication Log", icon: "Pill",
              description: "Give the medicines parents have asked for." },
    },
  ],
});

/**
 * Vaccination & growth — each child's vaccines by the IAP schedule (due dates
 * from date of birth; parents mark doses given with a card photo, staff
 * verify) and height/weight against the WHO standards, with a staff-only flag
 * outside the 3rd–97th weight percentile. Teachers measure the class on the
 * phone; parents see vaccines and the growth chart at /parent-health.
 */
export const vaccinationGrowthModule = defineModule({
  id: "vaccination_growth",
  label: "Vaccination & Growth",
  icon: "Syringe",
  category: "daily_ops",
  capability: "vaccination_growth.view",
  actions: ["view", "create", "edit", "delete", "mark", "approve", "export"],
  keywords: [
    "vaccination", "vaccine", "vaccines", "immunisation", "immunization", "iap", "shots", "injection",
    "growth", "height", "weight", "bmi", "who", "percentile", "growth chart", "health",
  ],
  surfaces: { care: { order: 26, roles: { teacher: 26, reception: 36, admin: 66 } } },
  routes: [
    {
      path: "/vaccination-growth", routeKey: "vaccination-growth", label: "Vaccination & Growth", icon: "Syringe",
      nav: [{ category: "daily_ops", order: 48 }],
      grid: { section: "daily_care", label: "Vaccination & Growth", icon: "Syringe",
              description: "Vaccines due by the IAP schedule, parent reports to verify, and height and weight against WHO." },
    },
  ],
});

/**
 * Inventory & School Store — consumable stock with stock in/out and low-stock
 * alerts, the fixed-asset register, and the orders parents place in the
 * school store (they pay at the office; handing over takes stock off the
 * shelf). Owners and admins only. Desktop only: no `surfaces.care`.
 */
export const inventoryModule = defineModule({
  id: "inventory",
  label: "Inventory & Store",
  icon: "Boxes",
  category: "daily_ops",
  capability: "inventory.view",
  actions: ["view", "create", "edit", "delete", "export"],
  desktopOnly: true,
  keywords: [
    "inventory", "stock", "store", "shop", "school store", "uniform", "uniforms", "books", "kit",
    "stationery", "supplies", "asset", "assets", "furniture", "reorder", "low stock", "order", "orders",
  ],
  routes: [
    {
      path: "/inventory", routeKey: "inventory", label: "Inventory & Store", icon: "Boxes",
      nav: [{ category: "daily_ops", order: 50 }],
      grid: { section: "daily_care", label: "Inventory & Store", icon: "Boxes",
              description: "Stock, low-stock alerts, the asset register and school store orders." },
    },
  ],
});

export default [
  attendanceModule, napTrackerModule, foodMenuModule,
  foodConsumptionModule, careHygieneModule, medicationModule, transportModule, vaccinationGrowthModule, inventoryModule,
];
