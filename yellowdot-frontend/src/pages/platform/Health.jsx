/**
 * Health.jsx — Platform console · Health
 * ─────────────────────────────────────────────────────────────────────
 * Whether KUE BOXS is up, when it was not, and what is broken. The alerts on
 * an operator's phone open this page. developer / super_admin only, matching
 * /api/platform/health.
 */
import { useCallback, useEffect, useState } from "react";
import health from "../../services/platformHealthService";
import { useToast } from "../../components/ui";

const REFRESH_MS = 60_000;
const S = {
  page: { maxWidth: 1000, margin: "0 auto" },
  h1: { fontSize: 24, fontWeight: 700, color: "#1C1917", margin: 0 },
  h2: { fontSize: 16, fontWeight: 700, color: "#1C1917", margin: "28px 0 10px" },
  muted: { color: "#78716C", fontSize: 13, margin: 0 },
  card: { background: "#FFFFFF", border: "1px solid #E7E2D9", borderRadius: 12, padding: 16, marginBottom: 10 },
  ghost: { background: "transparent", color: "#44403C", border: "1.5px solid #E7E2D9", borderRadius: 8, padding: "8px 14px", fontWeight: 600, cursor: "pointer", fontSize: 13, font: "inherit" },
  error: { background: "#FEE2E2", color: "#B91C1C", borderRadius: 8, padding: "10px 14px", fontSize: 13, margin: "16px 0" },
  pill: { borderRadius: 20, padding: "2px 10px", fontSize: 12, fontWeight: 600, whiteSpace: "nowrap" },
};
const SOURCE = { server: "Server", crash: "Server crash", job: "Timed job", app: "App screen" };

const when = iso => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
function lasted(o) {
  const mins = Math.max(1, Math.round((new Date(o.to) - new Date(o.from)) / 60_000));
  return mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

export default function Health() {
  const { show } = useToast();
  const [data, setData] = useState(null);
  const [now, setNow] = useState(null);      // null = asking, "ok" | "down" | "unreachable"
  const [error, setError] = useState("");
  const [showFixed, setShowFixed] = useState(false);
  const [testing, setTesting] = useState(false);

  const load = useCallback(() => {
    health.now().then(s => setNow(s.status), () => setNow("unreachable"));
    return health.get().then(d => { setData(d); setError(""); }, () => setError("Could not load the list. It will try again in a minute."));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  async function fixed(id) {
    try {
      await health.markFixed(id);
      setData(d => ({ ...d, problems: d.problems.map(p => (p.id === id ? { ...p, status: "fixed" } : p)) }));
    } catch { show("Could not mark it fixed. Please try again.", "error"); }
  }
  async function test() {
    setTesting(true);
    try {
      const { sent } = await health.testAlert();
      if (sent) show("Test alert sent. It should reach your phone in a few seconds.", "success");
      else show("No alert was sent: this login has no school to receive it in.", "error");
    } catch { show("Could not send the test alert.", "error"); }
    finally { setTesting(false); }
  }

  const open = (data?.problems || []).filter(p => p.status !== "fixed");
  const done = (data?.problems || []).filter(p => p.status === "fixed");

  return (
    <div style={S.page}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap", marginBottom: 20 }}>
        <h1 style={S.h1}>Health</h1>
        <button style={S.ghost} onClick={test} disabled={testing}>{testing ? "Sending…" : "Send me a test alert"}</button>
      </div>

      <Now state={now} />
      {data && !data.recording && <p style={{ ...S.muted, marginTop: 10 }}>Recording is off on this server, so new problems are not saved here.</p>}
      {error && <div style={S.error} role="alert">{error}</div>}

      <h2 style={S.h2}>Problems{data ? ` (${open.length})` : ""}</h2>
      {!data && !error && <p style={S.muted}>Loading…</p>}
      {data && !open.length && <div style={S.card}><p style={{ margin: 0, fontWeight: 600 }}>No open problems</p></div>}
      {open.map(p => <Problem key={p.id} p={p} onFixed={fixed} />)}
      {done.length > 0 && (
        <button style={S.ghost} onClick={() => setShowFixed(v => !v)} aria-expanded={showFixed}>{showFixed ? "Hide" : "Show"} fixed ({done.length})</button>
      )}
      {showFixed && <div style={{ marginTop: 10 }}>{done.map(p => <Problem key={p.id} p={p} />)}</div>}

      <h2 style={S.h2}>Downtime</h2>
      {data && !data.outages.length && <div style={S.card}><p style={{ margin: 0, fontWeight: 600 }}>None recorded</p></div>}
      {data?.outages.map(o => (
        <div key={o.id} style={{ ...S.card, display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <span><b>{lasted(o)}</b> · {o.kind === "database" ? "Database not reachable" : "Server down"}</span>
          <span style={S.muted}>{when(o.from)} to {when(o.to)}</span>
        </div>
      ))}
    </div>
  );
}

const NOW = {
  ok:          ["Everything is up", "The server and the database are answering.", "#DCFCE7", "#166534"],
  down:        ["The database is not answering", "The server is running, but the app cannot load or save.", "#FEE2E2", "#991B1B"],
  unreachable: ["The server is not answering", "Nobody can use the app right now, or this device is offline.", "#FEE2E2", "#991B1B"],
};
function Now({ state }) {
  const [title, body, background, color] = NOW[state] || ["Checking…", "", "#F5F5F4", "#44403C"];
  return (
    <div role="status" style={{ background, color, borderRadius: 12, padding: 16 }}>
      <div style={{ fontWeight: 700, fontSize: 16 }}>{title}</div>
      {body && <div style={{ fontSize: 13, marginTop: 2 }}>{body}</div>}
    </div>
  );
}

function Problem({ p, onFixed }) {
  const crash = p.source === "crash";
  return (
    <section style={S.card} aria-label={p.where}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span style={{ ...S.pill, background: crash ? "#FEE2E2" : "#F5F5F4", color: crash ? "#991B1B" : "#44403C" }}>{SOURCE[p.source] || p.source}</span>
        <b style={{ overflowWrap: "anywhere", minWidth: 0 }}>{p.where}</b>
      </div>
      <p style={{ margin: "8px 0", fontSize: 14, overflowWrap: "anywhere" }}>{p.message}</p>
      <p style={S.muted}>
        {p.count === 1 ? "Once" : `${p.count} times`} · last {when(p.lastAt)}{p.count > 1 && ` · first ${when(p.firstAt)}`}
        {p.schools?.length > 0 && ` · ${p.schools.join(", ")}`}
      </p>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start", marginTop: 10, flexWrap: "wrap" }}>
        {onFixed && <button style={S.ghost} onClick={() => onFixed(p.id)}>Mark fixed</button>}
        {(p.stack || p.device) && (
          <details style={{ flex: 1, minWidth: 220, fontSize: 13 }}>
            <summary style={{ cursor: "pointer", padding: "9px 0" }}>Details</summary>
            {p.device && <p style={S.muted}>{p.device}</p>}
            {p.stack && <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12, margin: "8px 0 0" }}>{p.stack}</pre>}
          </details>
        )}
      </div>
    </section>
  );
}
