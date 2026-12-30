/** menuPlan.js — the food menu as a plan: which meals, which days, what to copy. */

/** The six meals of a day, in order, and what each is usually served in. */
export const MEALS = [
  { type: "Breakfast",   unit: "plate" },
  { type: "Mid-Morning", unit: "pcs"   },
  { type: "Roti Sabzi",  unit: "plate" },
  { type: "Dal Rice",    unit: "bowl"  },
  { type: "Milk",        unit: "cup"   },
  { type: "Snacks",      unit: "pcs"   },
];
export const UNITS = ["pcs", "bowl", "cup", "glass", "plate", "packet"];
export const MAX_DISH = 120;   // foodMenuController refuses longer

export const slotKey = (date, meal) => `${date}|${meal}`;

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const isSunday = iso => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;

/**
 * { [date]: { [meal]: { itemName, unitType, failed } } } from the saved rows and
 * the changes on their way to the server. A day with no dishes is left out.
 * Older saves can hold several rows for one meal; all of them are shown.
 */
export function planOf(menus, drafts) {
  const plan = {};
  for (const m of menus) {
    if (!m.itemName || drafts[slotKey(m.date, m.mealType)]) continue;
    const day = (plan[m.date] ||= {});
    const had = day[m.mealType];
    day[m.mealType] = had ? { ...had, itemName: `${had.itemName}, ${m.itemName}` } : { itemName: m.itemName, unitType: m.unitType };
  }
  for (const [key, d] of Object.entries(drafts)) {
    const [date, meal] = key.split("|");
    if (d.itemName) (plan[date] ||= {})[meal] = d;
  }
  return plan;
}

/** { [meal]: [{ itemName, unitType }] }: dishes served before, most often first, then most recent. */
export function dishesByMeal(menus) {
  const seen = {};
  for (const m of [...menus].sort((a, b) => b.date.localeCompare(a.date))) {
    const name = m.itemName.trim();
    if (!name) continue;
    const dishes = (seen[m.mealType] ||= new Map());
    const had = dishes.get(name.toLowerCase());
    if (had) had.times += 1;
    else dishes.set(name.toLowerCase(), { itemName: name, unitType: m.unitType, times: 1 });
  }
  return Object.fromEntries(Object.entries(seen).map(([meal, dishes]) => [meal, [...dishes.values()].sort((a, b) => b.times - a.times)]));
}

/** Dishes to offer for what has been typed: those that start with it, then those that contain it. */
export function matching(dishes, text, limit = 5) {
  const q = text.trim().toLowerCase();
  const starts = dishes.filter(d => d.itemName.toLowerCase().startsWith(q));
  const holds  = dishes.filter(d => !starts.includes(d) && d.itemName.toLowerCase().includes(q));
  return [...starts, ...holds].filter(d => d.itemName.toLowerCase() !== q).slice(0, limit);
}

/** The last day before `date` that has a menu. */
export const dayBefore = (plan, date) => Object.keys(plan).filter(d => d < date).sort().pop();

const adds = (plan, from, to) => MEALS.some(m => plan[from]?.[m.type] && !plan[to]?.[m.type]);

/**
 * What copying the last planned week into `week` would do: { monday, days }, or
 * null if it would add nothing. Days already over are left as they were.
 */
export function weekToCopy(plan, week, today) {
  const last = dayBefore(plan, week[0]);
  if (!last) return null;
  let monday = week[0];
  while (monday > last) monday = addDays(monday, -7);
  const days = week.map((to, i) => ({ from: addDays(monday, i), to })).filter(d => d.to >= today && adds(plan, d.from, d.to));
  return days.length ? { monday, days } : null;
}
