/** franchiseUtils.js — wording shared by head office and My Franchise. */
import { schoolToday } from "../../utils/schoolDate";
import { inr, pct } from "../reportCenter/reportUtils";

export const METHODS = [
  { value: "percent",   label: "% of fees received" },
  { value: "fixed",     label: "Fixed amount a month" },
  { value: "per_child", label: "Amount per child a month" },
];
export const PAY_MODES = [
  { value: "bank_transfer", label: "Bank transfer" }, { value: "upi", label: "UPI" },
  { value: "cheque", label: "Cheque" }, { value: "cash", label: "Cash" }, { value: "other", label: "Other" },
];
export const payModeLabel = v => PAY_MODES.find(m => m.value === v)?.label || "";

export function termsText(t) {
  const main = t.method === "percent" ? `${t.rate}% of fees received`
    : t.method === "per_child" ? `${inr(t.rate)} per child a month` : `${inr(t.rate)} a month`;
  return [main, t.minimum > 0 && `at least ${inr(t.minimum)}`, t.gstPercent > 0 && `plus ${pct(t.gstPercent)} GST`].filter(Boolean).join(", ");
}

export function renewalText({ state, daysLeft }) {
  if (state === "ended") return "Ended";
  if (state === "expired") return `Expired ${-daysLeft} ${daysLeft === -1 ? "day" : "days"} ago`;
  if (state === "due") return daysLeft === 0 ? "Ends today" : `Renew in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
  return "Active";
}
export const RENEWAL_TONE = { ended: "neutral", expired: "danger", due: "warn", ok: "success" };
export const STATUS = {
  draft:  { label: "Draft",  tone: "neutral" },
  issued: { label: "Unpaid", tone: "warn" },
  paid:   { label: "Paid",   tone: "success" },
};

/** The last finished month: the newest one a statement can exist for. */
export function lastMonth(today = schoolToday()) {
  const [y, m] = today.split("-").map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
}
export const money = v => (typeof v === "number" ? (v < 0 ? `−${inr(-v)}` : inr(v)) : "—");
