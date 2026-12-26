import { SCHOOL_TIMEZONE } from "./schoolDate";

/** "Good morning" / "Good afternoon" / "Good evening" by the school's clock. */
export function greeting(now) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TIMEZONE, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
