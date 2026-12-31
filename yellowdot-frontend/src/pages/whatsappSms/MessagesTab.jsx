/** MessagesTab.jsx — one week of messages to parents, newest first. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Button } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import parentMessageService, { messageError } from "../../services/parentMessageService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, th, td, dateInput, fmtDate } from "../reportCenter/reportUtils";
import { FILTERS, statusOf, typeLabel, fmtTime } from "./messageMeta";

const PAGE = 100;

export default function MessagesTab() {
  const [to, setTo] = useState(schoolToday());
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [shown, setShown] = useState(PAGE);

  const load = useCallback(async () => {
    setError(""); setData(null);
    try { setData(await parentMessageService.list(to)); }
    catch (e) { setError(messageError(e, "Could not load the messages.")); }
  }, [to]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => {
    const c = { all: data?.messages.length || 0 };
    for (const m of data?.messages || []) { const f = statusOf(m.status).filter; c[f] = (c[f] || 0) + 1; }
    return c;
  }, [data]);
  const rows = (data?.messages || []).filter(m => filter === "all" || statusOf(m.status).filter === filter);

  return (
    <div>
      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
        <div role="group" aria-label="Show" style={{ display: "flex", gap: 6 }}>
          {FILTERS.map(f => (
            <Button key={f.id} size="sm" variant={filter === f.id ? "primary" : "outline"} aria-pressed={filter === f.id}
              onClick={() => { setFilter(f.id); setShown(PAGE); }}>{f.label} {data ? counts[f.id] || 0 : ""}</Button>
          ))}
        </div>
        <label style={{ ...muted, display: "flex", alignItems: "center", gap: 6, marginLeft: "auto" }}>
          Week ending
          <input type="date" value={to} max={schoolToday()} style={dateInput}
            onChange={e => { if (e.target.value) { setTo(e.target.value); setShown(PAGE); } }} />
        </label>
      </div>
      <ErrorLine error={error} onRetry={load} />
      {!data && !error && <p style={muted}>Loading…</p>}
      {data && !rows.length && (
        <div style={{ ...card, padding: "28px 18px", textAlign: "center" }}>
          <p style={{ ...muted, margin: 0 }}>
            {data.messages.length ? "No messages of this kind in this week." : `No messages from ${fmtDate(data.from)} to ${fmtDate(data.to)}.`}
          </p>
        </div>
      )}
      {rows.length > 0 && (
        <section style={{ ...card, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
              {["When", "Parent", "Message", "Status"].map(h => <th key={h} style={th}>{h}</th>)}
            </tr></thead>
            <tbody>
              {rows.slice(0, shown).map(m => {
                const s = statusOf(m.status);
                return (
                  <tr key={m.id} style={{ borderTop: "1px solid var(--yd-border)" }}>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtTime(m.createdAt)}</td>
                    <td style={{ ...td, minWidth: 170 }}>
                      <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{m.parentName || m.relation}</div>
                      <div style={muted}>{[m.parentName && m.relation, m.studentName].filter(Boolean).join(" of ")}</div>
                      <div style={{ ...muted, whiteSpace: "nowrap" }}>{m.phone}</div>
                    </td>
                    <td style={{ ...td, maxWidth: 560 }}>
                      <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{typeLabel(m.type)}</div>
                      <div style={{ color: "var(--yd-text-muted)", overflowWrap: "anywhere" }}>{m.text}</div>
                    </td>
                    <td style={{ ...td, minWidth: 190, maxWidth: 280 }}>
                      <Badge variant={s.variant}>{s.label}</Badge>
                      {m.reason && s.filter !== "delivered" && <div style={{ ...muted, fontSize: 12, marginTop: 4, overflowWrap: "anywhere" }}>{m.reason}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      {rows.length > shown && <div style={{ marginTop: 12, textAlign: "center" }}><Button variant="outline" onClick={() => setShown(n => n + PAGE)}>Show more</Button></div>}
    </div>
  );
}
