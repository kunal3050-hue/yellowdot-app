/** Words for a trial agreed with a new school, the same on the school's page and in the console. */
import { rupees } from "./plans";

export const longDay = day => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const trialDates = o => `${longDay(o.startsOn)} to ${longDay(o.endsOn)}`;
export const trialPrice = o => (o.price ? `${rupees(o.price)} ${o.priceBasis === "month" ? "a month" : "for the whole trial"}, before GST` : "No charge");
