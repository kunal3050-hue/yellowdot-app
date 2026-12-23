/**
 * PhoneGrowth.jsx — Vaccination & growth as a phone screen.
 *   Measure   pick a class, enter each child's height and weight for today
 *   Vaccines  children with doses overdue, due or waiting to be verified;
 *             open one to record a dose from the card or verify a parent's report
 * pages/vaccination/VaccinationGrowth.jsx owns meta and the overview; the
 * schedule and charts are on a computer.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Chip, Empty, GhostList, PhoneTools, Problem, Sheet } from "../components/PhoneUI";
import { useToast } from "../../components/ui";
import vaccinationService, { vaccinationError } from "../../services/vaccinationService";
import { fmtDate } from "../../pages/vaccination/vaccinationMeta";

export default function PhoneGrowth({ meta, overview, error, onRetry, onChanged }) {
  const { t } = useTranslation("staff");
  const [view, setView] = useState("measure");

  if (error) return <div className="pu"><Problem text={error} onRetry={onRetry} /></div>;
  if (!meta || !overview) return <div className="pu"><GhostList /></div>;
  const attention = overview.children.filter(k => k.overdue.length || k.dueNow.length || k.counts.reported).length;

  return (
    <div className="pu">
      <PhoneTools>
        <Chip label={t("growth.measure")} active={view === "measure"} onClick={() => setView("measure")} />
        <Chip label={t("growth.vaccines")} count={attention || null} alert={attention > 0} active={view === "vaccines"} onClick={() => setView("vaccines")} />
      </PhoneTools>
      {view === "measure"
        ? <Measure meta={meta} t={t} onChanged={onChanged} />
        : <Vaccines meta={meta} overview={overview} t={t} onChanged={onChanged} />}
    </div>
  );
}

// ── Measure ─────────────────────────────────────────────────────────────────

function Measure({ meta, t, onChanged }) {
  const { show: toast } = useToast();
  const classes = meta.classes || [];
  const [classId, setClassId] = useState(classes[0]?.id || "");
  const [sheet, setSheet] = useState(null);
  const [values, setValues] = useState({});
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!classId) return;
    setSheet(null); setProblem("");
    try {
      const s = await vaccinationService.sheet(classId, meta.today);
      setSheet(s);
      setValues(Object.fromEntries(s.rows.map(r => [r.studentId, { heightCm: r.current?.heightCm ?? "", weightKg: r.current?.weightKg ?? "" }])));
    } catch (e) { setProblem(vaccinationError(e, t("growth.loadFailed"))); }
  }, [classId, meta.today, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const changed = (sheet?.rows || []).filter(r => {
    const v = values[r.studentId] || {};
    return String(v.heightCm ?? "") !== String(r.current?.heightCm ?? "") || String(v.weightKg ?? "") !== String(r.current?.weightKg ?? "");
  });
  const set = (id, k, v) => setValues(p => ({ ...p, [id]: { ...p[id], [k]: v } }));

  const save = async () => {
    setSaving(true);
    try {
      const saved = await vaccinationService.saveGrowth(meta.today, changed.map(r => ({ studentId: r.studentId, ...values[r.studentId] })));
      toast(t("growth.saved", { count: saved.length }), "success");
      await load(); onChanged();
    } catch (e) { toast(vaccinationError(e, t("growth.saveFailed")), "error"); }
    finally { setSaving(false); }
  };

  if (!classes.length) return <Empty><p>{t("growth.noClasses")}</p></Empty>;
  return (
    <>
      {classes.length > 1 && (
        <PhoneTools>
          {classes.map(c => <Chip key={c.id} label={c.name} active={classId === c.id} onClick={() => setClassId(c.id)} />)}
        </PhoneTools>
      )}
      <p className="pu-group">{t("growth.todayUnits", { date: fmtDate(meta.today) })}</p>
      {problem ? <Problem text={problem} onRetry={load} /> : !sheet ? <GhostList /> : !sheet.rows.length ? (
        <Empty><p>{t("growth.noChildren")}</p></Empty>
      ) : (
        <ul className="pu-list">
          {sheet.rows.map(r => {
            const v = values[r.studentId] || {};
            return (
              <li key={r.studentId} className="pu-row" style={{ gap: 8 }}>
                <span className="pu-info">
                  <span className="pu-name" style={blockLine}>{r.studentName}</span>
                  <span className="pu-meta" style={blockLine}>
                    {r.previous ? t("growth.last", { h: r.previous.heightCm ?? "—", w: r.previous.weightKg ?? "—", date: fmtDate(r.previous.date) }) : t("growth.firstTime")}
                  </span>
                </span>
                <input className="pu-field" style={numBox} type="number" inputMode="decimal" step="0.1" placeholder={t("growth.cm")}
                  disabled={!meta.can.mark} value={v.heightCm} onChange={e => set(r.studentId, "heightCm", e.target.value)} aria-label={t("growth.heightOf", { name: r.studentName })} />
                <input className="pu-field" style={numBox} type="number" inputMode="decimal" step="0.1" placeholder={t("growth.kg")}
                  disabled={!meta.can.mark} value={v.weightKg} onChange={e => set(r.studentId, "weightKg", e.target.value)} aria-label={t("growth.weightOf", { name: r.studentName })} />
              </li>
            );
          })}
        </ul>
      )}
      {meta.can.mark && sheet?.rows?.length > 0 && (
        <div className="pu-body" style={{ position: "sticky", bottom: 0, paddingTop: 8, paddingBottom: 8, background: "var(--yd-bg, var(--yd-surface))" }}>
          <button type="button" className="pu-act pu-act--in" style={bigBtn} disabled={saving || !changed.length} onClick={save}>
            {saving ? "…" : changed.length ? t("growth.saveCount", { count: changed.length }) : t("common:actions.save")}
          </button>
        </div>
      )}
    </>
  );
}

// ── Vaccines ────────────────────────────────────────────────────────────────

function Vaccines({ meta, overview, t, onChanged }) {
  const [openId, setOpenId] = useState("");
  const list = useMemo(() => overview.children
    .filter(k => k.overdue.length || k.dueNow.length || k.counts.reported)
    .sort((a, b) => b.overdue.length - a.overdue.length || a.studentName.localeCompare(b.studentName)), [overview]);

  if (!list.length) return <Empty><p>{t("growth.allUpToDate")}</p></Empty>;
  return (
    <>
      <ul className="pu-list">
        {list.map(k => (
          <li key={k.studentId} className="pu-row">
            <button type="button" className="pu-open" onClick={() => setOpenId(k.studentId)}>
              <span className="pu-ava" aria-hidden="true" style={{ background: "var(--yd-yellow-light)" }}>💉</span>
              <span className="pu-info">
                <span className="pu-name">{k.studentName}</span>
                <span className="pu-meta">
                  {[
                    k.overdue.length ? t("growth.overdueN", { count: k.overdue.length }) : "",
                    k.dueNow.length ? t("growth.dueN", { count: k.dueNow.length }) : "",
                    k.counts.reported ? t("growth.toVerifyN", { count: k.counts.reported }) : "",
                  ].filter(Boolean).join(" · ")}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {openId && <ChildSheet studentId={openId} meta={meta} t={t} onClose={() => setOpenId("")} onChanged={onChanged} />}
    </>
  );
}

function ChildSheet({ studentId, meta, t, onClose, onChanged }) {
  const { show: toast } = useToast();
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState("");
  const [dates, setDates] = useState({});

  const load = useCallback(async () => {
    try { setData(await vaccinationService.child(studentId)); setProblem(""); }
    catch (e) { setProblem(vaccinationError(e, t("growth.loadFailed"))); }
  }, [studentId, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const act = async (key, fn, done) => {
    setBusy(key);
    try { await fn(); toast(done, "success"); await load(); onChanged(); }
    catch (e) { toast(vaccinationError(e, t("growth.saveFailed")), "error"); }
    finally { setBusy(""); }
  };

  const open = (data?.vaccines || []).filter(v => ["overdue", "due", "reported"].includes(v.status));
  return (
    <Sheet title={data?.child?.studentName || t("growth.vaccines")} onClose={onClose}>
      {problem ? <Problem text={problem} onRetry={load} /> : !data ? <GhostList /> : !open.length ? (
        <Empty><p>{t("growth.childUpToDate")}</p></Empty>
      ) : (
        <ul className="pu-list">
          {open.map(v => {
            const rec = v.record && v.record.status === "reported" ? v.record : null;
            return (
              <li key={v.code} className="pu-row pu-row--top" style={{ flexWrap: "wrap", gap: 8 }}>
                <span className="pu-info" style={{ flex: "1 1 60%" }}>
                  <span className="pu-name" style={blockLine}>{v.name}</span>
                  <span className={`pu-note ${v.status === "overdue" ? "pu-note--bad" : v.status === "reported" ? "pu-note--wait" : ""}`}>
                    {rec ? t("growth.parentSaysGiven", { date: fmtDate(rec.givenOn) }) : v.status === "overdue" ? t("growth.overdueSince", { date: fmtDate(v.dueDate) }) : t("growth.dueOn", { date: fmtDate(v.dueDate) })}
                  </span>
                </span>
                {rec && meta.can.approve ? (
                  <button type="button" className="pu-act pu-act--in" disabled={!!busy} onClick={() => act(v.code, () => vaccinationService.verify(rec.id), t("growth.verified"))}>
                    {t("growth.verify")}
                  </button>
                ) : !rec && meta.can.mark ? (
                  <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input type="date" className="pu-field" style={{ width: 150 }} max={data.today} value={dates[v.code] || data.today}
                      onChange={e => setDates(d => ({ ...d, [v.code]: e.target.value }))} aria-label={t("growth.givenOn")} />
                    <button type="button" className="pu-act pu-act--in" disabled={!!busy}
                      onClick={() => act(v.code, () => vaccinationService.recordDose(studentId, { code: v.code, givenOn: dates[v.code] || data.today }),
                        meta.can.approve ? t("growth.recordedVerified") : t("growth.recordedWaiting"))}>
                      {t("growth.record")}
                    </button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}

// .pu-name/.pu-meta stack only inside .pu-open; these rows hold inputs instead.
const blockLine = { display: "block" };
const numBox = { width: 72, padding: "0 8px", textAlign: "center" };
const bigBtn = { width: "100%", height: 48, fontSize: 16 };
