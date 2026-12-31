/** auditUtils.js — wording and small sums shared by the audit pages. */
import { fmtDate } from "../reportCenter/reportUtils";

export const RESULTS = [
  { id: "pass",   label: "Pass",           tone: "success", color: "var(--yd-success)", mark: 1 },
  { id: "partly", label: "Partly",         tone: "warn",    color: "var(--yd-warning, #B45309)", mark: 0.5 },
  { id: "fail",   label: "Fail",           tone: "danger",  color: "var(--yd-danger)", mark: 0 },
  { id: "na",     label: "Not applicable", tone: "neutral", color: "var(--yd-text-muted)" },
];
export const RESULT = Object.fromEntries(RESULTS.map(r => [r.id, r]));

/** Same sum as the server: "not applicable" and unanswered points are left out. */
export function scoreOf(rows) {
  const marks = rows.map(r => RESULT[r.result]?.mark).filter(m => m !== undefined);
  return marks.length ? Math.round((marks.reduce((a, b) => a + b, 0) / marks.length) * 100) : null;
}
export const scoreText = s => (typeof s === "number" ? `${s}%` : "—");

export function fixStatus(f) {
  if (f.status === "done") return { label: "Fixed", tone: "success" };
  if (f.status === "submitted") return { label: "Proof sent", tone: "info" };
  return f.overdue ? { label: `Overdue since ${fmtDate(f.dueDate)}`, tone: "danger" } : { label: `Fix by ${fmtDate(f.dueDate)}`, tone: "warn" };
}
