/**
 * VaccinationGrowth.jsx — Vaccination & growth (roadmap module 51)
 * ─────────────────────────────────────────────────────────────────────
 * Tabs:
 *   Children   every child: overdue / due doses, reports to verify, last
 *              height and weight with the WHO growth flag; opens a drawer
 *   To verify  parent reports waiting for the school, with the card photo
 *   Measure    a class's height and weight for one date
 *   Schedule   IAP doses switched on or off, and the school's own
 *
 * Owners and admins do everything; reception records and verifies doses;
 * teachers record doses (which then wait to be verified) and measure.
 * On a phone this renders staffMobile/screens/PhoneGrowth.jsx.
 * Saved on the server (/api/vaccination).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useIsMobile } from "../../hooks/useIsMobile";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, Badge, useToast } from "../../components/ui";
import vaccinationService, { vaccinationError } from "../../services/vaccinationService";
import PhoneGrowth from "../../staffMobile/screens/PhoneGrowth";
import ChildHealthDrawer from "./ChildHealthDrawer";
import ScheduleTab from "./ScheduleTab";
import { FLAG_LABEL, fmtAge, fmtDate, muted, errorBox, empty, field, th, td } from "./vaccinationMeta";

export default function VaccinationGrowth() {
  const isMobile = useIsMobile();
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "children";
  const setTab = id => setParams(p => { p.set("tab", id); return p; }, { replace: true });

  const [meta, setMeta] = useState(null);
  const [overview, setOverview] = useState(null);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [m, o, p] = await Promise.all([vaccinationService.meta(), vaccinationService.overview(), vaccinationService.pending()]);
      setMeta(m); setOverview(o); setPending(p);
    } catch (e) { setError(vaccinationError(e, "Could not open Vaccination & growth.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  if (isMobile) return <PhoneGrowth meta={meta} overview={overview} error={error} onRetry={load} onChanged={load} />;

  const header = <PageHeader title="Vaccination & growth" tag="Daily Ops" subtitle="Vaccines due by the IAP schedule, and height and weight against the WHO standards" onRefresh={load} />;
  if (error && !meta) {
    return <PageShell header={header}><div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div></PageShell>;
  }

  const kids = overview?.children || [];
  const can = meta?.can || {};
  const tabs = [
    { id: "children", label: "Children" },
    { id: "verify", label: `To verify${pending?.length ? ` (${pending.length})` : ""}` },
    { id: "measure", label: "Measure" },
    { id: "schedule", label: "Schedule" },
  ];

  return (
    <PageShell
      header={header}
      kpis={(
        <KpiRow maxWidth={1000}>
          <KpiCard label="Children" value={overview ? kids.length : "—"} loading={!overview} />
          <KpiCard label="With overdue vaccines" value={overview ? kids.filter(k => k.overdue.length).length : "—"} loading={!overview} />
          <KpiCard label="Reports to verify" value={pending ? pending.length : "—"} loading={!pending} />
          <KpiCard label="Growth flags" value={overview ? kids.filter(k => k.lastGrowth?.flag).length : "—"} loading={!overview} />
        </KpiRow>
      )}
    >
      <div style={{ marginBottom: 16 }}><Tabs tabs={tabs} activeTab={tab} onChange={setTab} /></div>

      {tab === "children" && <ChildrenTab meta={meta} kids={overview ? kids : null} today={overview?.today} onOpen={setOpenId} />}
      {tab === "verify" && <VerifyTab pending={pending} can={can} toast={toast} onChanged={load} onOpen={setOpenId} />}
      {tab === "measure" && <MeasureTab meta={meta} can={can} toast={toast} onChanged={load} />}
      {tab === "schedule" && <ScheduleTab can={can} toast={toast} onChanged={load} />}

      {openId && <ChildHealthDrawer studentId={openId} can={can} toast={toast} onClose={() => setOpenId("")} onChanged={load} />}
    </PageShell>
  );
}

// ── Children ────────────────────────────────────────────────────────────────

const SHOW = [
  { id: "all", label: "All" },
  { id: "overdue", label: "Overdue" },
  { id: "due", label: "Due now" },
  { id: "flag", label: "Growth flag" },
  { id: "nodob", label: "Missing details" },
];

function ChildrenTab({ meta, kids, today, onOpen }) {
  const [classId, setClassId] = useState("");
  const [show, setShow] = useState("all");
  const [q, setQ] = useState("");
  const className = meta?.classes?.find(c => c.id === classId)?.name || "";

  const rows = useMemo(() => (kids || [])
    .filter(k => !classId || k.classId === classId || (!k.classId && k.className === className))
    .filter(k => !q || k.studentName.toLowerCase().includes(q.toLowerCase()))
    .filter(k => show === "all"
      || (show === "overdue" && k.overdue.length)
      || (show === "due" && k.dueNow.length)
      || (show === "flag" && k.lastGrowth?.flag)
      || (show === "nodob" && (!k.dob || !k.sex))), [kids, classId, className, q, show]);

  if (!kids) return <p style={muted}>Loading…</p>;
  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <select style={field} value={classId} onChange={e => setClassId(e.target.value)} aria-label="Class">
          <option value="">All classes</option>
          {(meta?.classes || []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input style={{ ...field, width: 200 }} placeholder="Search a child" value={q} onChange={e => setQ(e.target.value)} />
        <div style={{ display: "flex", gap: 6 }}>
          {SHOW.map(s => (
            <button key={s.id} type="button" aria-pressed={show === s.id} onClick={() => setShow(s.id)} style={{ ...chip, ...(show === s.id ? chipOn : null) }}>{s.label}</button>
          ))}
        </div>
      </div>
      {!rows.length ? <div style={empty}>No children match.</div> : (
        <table style={{ width: "100%", borderCollapse: "collapse", background: "var(--yd-surface)", borderRadius: 12 }}>
          <thead><tr>
            <th style={th}>Child</th><th style={th}>Class</th><th style={th}>Age</th><th style={th}>Vaccines</th>
            <th style={th}>Last height / weight</th><th style={th} />
          </tr></thead>
          <tbody>
            {rows.map(k => (
              <tr key={k.studentId} onClick={() => onOpen(k.studentId)} style={{ cursor: "pointer" }}>
                <td style={{ ...td, fontWeight: 600 }}>{k.studentName}</td>
                <td style={td}>{k.className || "—"}</td>
                <td style={td}>{k.dob ? fmtAge(k.dob, today) : <span style={muted}>No date of birth</span>}</td>
                <td style={td}>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    {k.overdue.length > 0 && <Badge variant="danger">{k.overdue.length} overdue</Badge>}
                    {k.dueNow.length > 0 && <Badge variant="warn">{k.dueNow.length} due</Badge>}
                    {k.counts.reported > 0 && <Badge variant="info">{k.counts.reported} to verify</Badge>}
                    {!k.overdue.length && !k.dueNow.length && !k.counts.reported && k.dob && <Badge variant="success">Up to date</Badge>}
                  </div>
                </td>
                <td style={td}>
                  {k.lastGrowth ? (
                    <span>
                      {k.lastGrowth.heightCm != null ? `${k.lastGrowth.heightCm} cm` : "—"} / {k.lastGrowth.weightKg != null ? `${k.lastGrowth.weightKg} kg` : "—"}
                      <span style={muted}> · {fmtDate(k.lastGrowth.date)}</span>
                      {k.lastGrowth.flag && <> <Badge variant="danger">{FLAG_LABEL[k.lastGrowth.flag]}</Badge></>}
                    </span>
                  ) : <span style={muted}>Not measured</span>}
                </td>
                <td style={{ ...td, textAlign: "right" }}><Button size="xs" variant="ghost">Open</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

// ── To verify ───────────────────────────────────────────────────────────────

function VerifyTab({ pending, can, toast, onChanged, onOpen }) {
  const [busy, setBusy] = useState("");
  const [photo, setPhoto] = useState(null);

  const act = async (id, fn, done) => {
    setBusy(id);
    try { await fn(); toast(done, "success"); onChanged(); }
    catch (e) { toast(vaccinationError(e), "error"); }
    finally { setBusy(""); }
  };

  if (!pending) return <p style={muted}>Loading…</p>;
  if (!pending.length) return <div style={empty}>Nothing to verify. Parents' reports appear here when they mark a dose given.</div>;
  return (
    <>
      {!can.approve && <p style={{ ...muted, marginBottom: 8 }}>Your role can see these but not verify them.</p>}
      <table style={{ width: "100%", borderCollapse: "collapse", background: "var(--yd-surface)" }}>
        <thead><tr>
          <th style={th}>Child</th><th style={th}>Vaccine</th><th style={th}>Given on</th><th style={th}>Reported</th><th style={th}>Card</th><th style={th} />
        </tr></thead>
        <tbody>
          {pending.map(r => (
            <tr key={r.id}>
              <td style={td}><button type="button" style={linkBtn} onClick={() => onOpen(r.studentId)}>{r.studentName}</button></td>
              <td style={td}>{r.name}{r.note && <div style={muted}>{r.note}</div>}</td>
              <td style={td}>{fmtDate(r.givenOn)}</td>
              <td style={td}>{r.reportedByName || "Parent"}<div style={muted}>{fmtDate(r.reportedAt)}</div></td>
              <td style={td}>
                {r.hasPhoto ? (
                  <Button size="xs" variant="ghost" onClick={async () => {
                    setPhoto({ name: r.name, src: null });
                    try { setPhoto({ name: r.name, src: (await vaccinationService.photo(r.id)) || "" }); } catch { setPhoto({ name: r.name, src: "" }); }
                  }}>View</Button>
                ) : <span style={muted}>None</span>}
              </td>
              <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                {can.approve && (
                  <>
                    <Button size="xs" variant="success" disabled={!!busy} onClick={() => act(r.id, () => vaccinationService.verify(r.id), `${r.name} verified`)}>Verify</Button>{" "}
                    <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => {
                      const reason = window.prompt(`Why can't ${r.name} be confirmed? The parent will see this.`);
                      if (reason && reason.trim()) act(r.id, () => vaccinationService.reject(r.id, reason.trim()), "Sent back to the parent");
                    }}>Send back</Button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {photo && (
        <div role="dialog" aria-label={`${photo.name} card`} onClick={() => setPhoto(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2000, padding: 24 }}>
          {photo.src === null ? <span style={{ color: "#fff" }}>Loading…</span>
            : photo.src ? <img src={photo.src} alt={`${photo.name} vaccination card`} style={{ maxWidth: "100%", maxHeight: "90vh", borderRadius: 12 }} />
            : <span style={{ color: "#fff" }}>No photo</span>}
        </div>
      )}
    </>
  );
}

// ── Measure ─────────────────────────────────────────────────────────────────

function MeasureTab({ meta, can, toast, onChanged }) {
  const classes = meta?.classes || [];
  const [classId, setClassId] = useState("");
  const [date, setDate] = useState(meta?.today || "");
  const [sheet, setSheet] = useState(null);
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const cid = classId || classes[0]?.id || "";
  const day = date || meta?.today || "";

  const load = useCallback(async () => {
    if (!cid || !day) return;
    setError(""); setSheet(null);
    try {
      const s = await vaccinationService.sheet(cid, day);
      setSheet(s);
      setValues(Object.fromEntries(s.rows.map(r => [r.studentId, {
        heightCm: r.current?.heightCm ?? "", weightKg: r.current?.weightKg ?? "",
      }])));
    } catch (e) { setError(vaccinationError(e, "Could not load the class.")); }
  }, [cid, day]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const set = (id, k, v) => setValues(prev => ({ ...prev, [id]: { ...prev[id], [k]: v } }));
  const changed = (sheet?.rows || []).filter(r => {
    const v = values[r.studentId] || {};
    return String(v.heightCm ?? "") !== String(r.current?.heightCm ?? "") || String(v.weightKg ?? "") !== String(r.current?.weightKg ?? "");
  });

  const save = async () => {
    setSaving(true);
    try {
      const saved = await vaccinationService.saveGrowth(day, changed.map(r => ({ studentId: r.studentId, ...values[r.studentId] })));
      const flagged = saved.filter(s => s.flag).length;
      toast(`Saved ${saved.length} ${saved.length === 1 ? "child" : "children"}${flagged ? ` · ${flagged} growth flag${flagged === 1 ? "" : "s"}` : ""}`, flagged ? "warn" : "success");
      await load(); onChanged();
    } catch (e) { toast(vaccinationError(e), "error"); }
    finally { setSaving(false); }
  };

  if (!meta) return <p style={muted}>Loading…</p>;
  if (!classes.length) return <div style={empty}>No classes yet. Add classes under Classes & batches first.</div>;
  return (
    <>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
        <select style={field} value={cid} onChange={e => setClassId(e.target.value)} aria-label="Class">
          {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="date" style={field} value={day} max={meta.today} onChange={e => setDate(e.target.value)} aria-label="Date measured" />
        <span style={muted}>Height in cm, weight in kg. Entering the same date again corrects it.</span>
        <div style={{ flex: 1 }} />
        {can.mark && <Button variant="primary" size="sm" disabled={saving || !changed.length} onClick={save}>{saving ? "Saving…" : `Save ${changed.length || ""}`.trim()}</Button>}
      </div>
      {error && <div style={errorBox}>{error}</div>}
      {!sheet ? <p style={muted}>Loading…</p> : !sheet.rows.length ? <div style={empty}>No children in this class.</div> : (
        <table style={{ width: "100%", borderCollapse: "collapse", background: "var(--yd-surface)" }}>
          <thead><tr>
            <th style={th}>Child</th><th style={th}>Last time</th><th style={th}>Height (cm)</th><th style={th}>Weight (kg)</th><th style={th}>Result</th>
          </tr></thead>
          <tbody>
            {sheet.rows.map(r => {
              const v = values[r.studentId] || {};
              return (
                <tr key={r.studentId}>
                  <td style={{ ...td, fontWeight: 600 }}>{r.studentName}{(!r.dob || !r.sex) && <div style={muted}>{!r.dob ? "No date of birth" : "No gender"} — no WHO comparison</div>}</td>
                  <td style={td}>{r.previous ? <>{r.previous.heightCm ?? "—"} cm / {r.previous.weightKg ?? "—"} kg<div style={muted}>{fmtDate(r.previous.date)}</div></> : <span style={muted}>—</span>}</td>
                  <td style={td}><input type="number" inputMode="decimal" step="0.1" min={meta.ranges.height[0]} max={meta.ranges.height[1]} style={{ ...field, width: 90 }}
                    disabled={!can.mark} value={v.heightCm} onChange={e => set(r.studentId, "heightCm", e.target.value)} aria-label={`${r.studentName} height`} /></td>
                  <td style={td}><input type="number" inputMode="decimal" step="0.1" min={meta.ranges.weight[0]} max={meta.ranges.weight[1]} style={{ ...field, width: 90 }}
                    disabled={!can.mark} value={v.weightKg} onChange={e => set(r.studentId, "weightKg", e.target.value)} aria-label={`${r.studentName} weight`} /></td>
                  <td style={td}>
                    {r.current ? (
                      <span>
                        {r.current.bmi != null && <span style={muted}>BMI {r.current.bmi} </span>}
                        {r.current.weightPercentile != null && <span style={muted}>· weight {r.current.weightPercentile} %ile </span>}
                        {r.current.flag && <Badge variant="danger">{FLAG_LABEL[r.current.flag]}</Badge>}
                      </span>
                    ) : <span style={muted}>—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

const chip = { padding: "5px 12px", borderRadius: 999, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", cursor: "pointer", font: "inherit", fontSize: 12 };
const chipOn = { borderColor: "var(--yd-yellow)", background: "var(--yd-yellow-50, #FFF9E6)", fontWeight: 700 };
const linkBtn = { background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 600, color: "var(--yd-charcoal)", cursor: "pointer", textDecoration: "underline" };
