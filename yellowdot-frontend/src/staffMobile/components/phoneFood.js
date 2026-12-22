/** phoneFood.js — what the two food screens on a phone share: days and meal icons. */
import { Cookie, CookingPot, EggFried, Milk, Soup, Wheat } from "lucide-react";
import { formatDate } from "../../i18n/format";

/** In the order they are eaten. */
export const MEAL_ICONS = {
  "Breakfast": EggFried, "Mid-Morning": Soup, "Roti Sabzi": Wheat,
  "Dal Rice": CookingPot, "Milk": Milk, "Snacks": Cookie,
};

const asDate = iso => new Date(`${iso}T00:00:00Z`);

export function formatDay(iso, options) {
  return formatDate(asDate(iso), { ...options, timeZone: "UTC" });
}

/** Monday to Sunday of the week `iso` falls in. */
export function weekOf(iso) {
  const monday = asDate(iso);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setUTCDate(d.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
}
