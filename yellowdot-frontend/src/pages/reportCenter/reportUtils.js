/**
 * reportUtils.js — Report Center's shared styles, formatting, periods and the
 * hook that loads a report. Components live in reportKit.jsx.
 */
import { useCallback, useEffect, useState } from "react";
import reportCenterService, { reportError } from "../../services/reportCenterService";
import { schoolToday } from "../../utils/schoolDate";

// ── Styles ──────────────────────────────────────────────────────────────────

export const card = {
  background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 12,
  boxShadow: "var(--yd-shadow-xs)",
};
export const muted = { color: "var(--yd-text-muted)", fontSize: 13 };
export const errorBox = {
  background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)",
  borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13,
};
export const grid2 = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: 16, marginBottom: 16 };
export const th = { padding: "10px 12px", fontWeight: 600, whiteSpace: "nowrap", userSelect: "none" };
export const td = { padding: "9px 12px", verticalAlign: "top" };
export const dateInput = {
  border: "1px solid var(--yd-border)", borderRadius: 8, padding: "5px 8px", fontSize: 13,
  background: "var(--yd-surface)", color: "var(--yd-charcoal)",
};

// ── Formatting ──────────────────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "22 Dec" this year, "22 Dec 2025" otherwise. */
export function fmtDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  return `${d} ${MONTHS[m - 1]}${schoolToday().slice(0, 4) === String(y) ? "" : ` ${y}`}`;
}
export const fmtMonth = ym => {
  const [y, m] = String(ym || "").split("-").map(Number);
  return m ? `${MONTHS[m - 1]} ${y}` : "";
};
/** Rupees, grouped the Indian way, no decimals on a whole amount. */
export function inr(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "₹0";
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
export const pct = v => `${Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;
export const num = v => Number(v || 0).toLocaleString("en-IN");

// ── Periods ─────────────────────────────────────────────────────────────────

const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

export const RANGE_PRESETS = [
  { id: "month", label: "This month" },
  { id: "last",  label: "Last month" },
  { id: "30",    label: "Last 30 days" },
  { id: "90",    label: "Last 90 days" },
];

/** Day-level presets, for logs read one day at a time (the gate register). */
export const DAY_PRESETS = [
  { id: "today",     label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7",         label: "Last 7 days" },
  { id: "month",     label: "This month" },
];

/** { from, to } for a preset, in the school's calendar. */
export function rangeFor(id, today = schoolToday()) {
  const [y, m] = today.split("-").map(Number);
  if (id === "last") return { from: iso(new Date(Date.UTC(y, m - 2, 1))), to: iso(new Date(Date.UTC(y, m - 1, 0))) };
  if (id === "today") return { from: today, to: today };
  if (id === "yesterday") return { from: addDays(today, -1), to: addDays(today, -1) };
  if (id === "7") return { from: addDays(today, -6), to: today };
  if (id === "30") return { from: addDays(today, -29), to: today };
  if (id === "90") return { from: addDays(today, -89), to: today };
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

// ── Loading ─────────────────────────────────────────────────────────────────

/** { data, error, loading, reload } for one section and its filters. */
export function useReport(section, params) {
  const key = JSON.stringify(params);
  const [state, setState] = useState({ data: null, error: "", loading: true });
  const load = useCallback(async () => {
    setState(s => ({ ...s, error: "", loading: true }));
    try {
      const data = await reportCenterService.report(section, JSON.parse(key));
      setState({ data, error: "", loading: false });
    } catch (e) {
      setState({ data: null, error: await reportError(e, "Could not load this report."), loading: false });
    }
  }, [section, key]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}
