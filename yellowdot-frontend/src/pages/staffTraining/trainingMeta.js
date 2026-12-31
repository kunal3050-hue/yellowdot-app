/**
 * trainingMeta.js — Staff Training: states, dates and small helpers shared by
 * the desktop page and the phone screen.
 */
import { useCallback, useEffect, useState } from "react";
import trainingService from "../../services/trainingService";

export { fmtTime, localToday } from "../staffChecklists/checklistMeta";
export { saveBlob } from "../staffHiring/hiringMeta";

/** An employee's state for a required training; the server works it out. */
export const STATE = {
  expired:  { label: "Expired",       variant: "danger",  color: "var(--yd-danger)" },
  missing:  { label: "Not done",      variant: "danger",  color: "var(--yd-danger)" },
  expiring: { label: "Expiring soon", variant: "warn",    color: "var(--yd-warning, #B45309)" },
  waiting:  { label: "To be checked", variant: "info",    color: "var(--yd-info, #2563EB)" },
  valid:    { label: "Valid",         variant: "success", color: "var(--yd-success)" },
};
export const STATE_ORDER = ["expired", "missing", "expiring", "waiting", "valid"];

export const RECORD_STATUS = {
  verified: { label: "Confirmed",     variant: "success" },
  pending:  { label: "To be checked", variant: "info" },
  rejected: { label: "Sent back",     variant: "danger" },
};
export const SOURCE = { office: "Added by the office", self: "Sent in", session: "Training session", course: "In-app course" };

export const MAX_CERT_BYTES = 5 * 1024 * 1024;
export const FILE_ACCEPT = ".pdf,image/jpeg,image/png";

/** "2027-01-04" → "4 Jan 2027", in the app's language ("hi" → hi-IN) */
export const fmtDay = (iso, lang = "en") =>
  (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString(`${lang.slice(0, 2)}-IN`, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

export const certName = r => `${r.trainingName} ${r.staffName}.${{ "application/pdf": "pdf", "image/png": "png" }[r.certificate?.contentType] || "jpg"}`;

/** The id in a YouTube link, or "" for any other link. */
export function youtubeId(link) {
  try {
    const u = new URL(link);
    const host = u.hostname.replace(/^(www|m)\./, "");
    const id = host === "youtu.be" ? u.pathname.slice(1)
      : host === "youtube.com" ? u.searchParams.get("v") || u.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1] : "";
    return /^[\w-]{6,20}$/.test(id || "") ? id : "";
  } catch { return ""; }
}

/** My training, for the desktop tab and the phone screen. */
export function useMyTraining() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    setError(null);
    try { setData(await trainingService.mine()); }
    catch (e) { setError(e); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  return { data, error, load };
}

/** A CSV download; text a spreadsheet would run as a formula is made plain. */
export function downloadCsv(name, header, rows) {
  const cell = v => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map(r => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const muted    = { color: "var(--yd-text-muted)", fontSize: 13 };
export const h3       = { fontSize: 14, fontWeight: 700, color: "var(--yd-charcoal)", margin: "0 0 8px" };
export const errorBox = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
export const empty    = { textAlign: "center", padding: "40px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14, fontSize: 14 };
export const panel    = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: "12px 14px", background: "var(--yd-surface)" };
export const toolbar  = { display: "flex", alignItems: "flex-end", gap: 12, margin: "14px 0", flexWrap: "wrap" };
export const grid2    = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 };
export const area     = { resize: "vertical", height: "auto", width: "100%" };
export const table    = { width: "100%", borderCollapse: "collapse", fontSize: 13, background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 12 };
export const th       = { textAlign: "left", padding: "10px 12px", fontSize: 12, color: "var(--yd-text-muted)", fontWeight: 600, borderBottom: "1px solid var(--yd-border)" };
export const td       = { padding: "10px 12px", borderBottom: "1px solid var(--yd-border)", color: "var(--yd-charcoal)", verticalAlign: "top" };
