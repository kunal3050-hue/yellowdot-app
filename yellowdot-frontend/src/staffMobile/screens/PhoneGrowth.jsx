/**
 * PhoneGrowth.jsx — Vaccination & growth as a phone screen.
 *   Measure   pick a class, enter each child's height and weight for today
 *   Vaccines  children to verify, overdue, due, or with no card entered, as
 *             small filters; one button per row: Verify, Record or Enter card
 *             (a whole card ticked at once)
 * pages/vaccination/VaccinationGrowth.jsx owns meta and the overview; the
 * schedule and charts are on a computer.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Chip, Empty, GhostList, PhoneTools, Problem, Sheet } from "../components/PhoneUI";
import { useToast } from "../../components/ui";
import vaccinationService, { vaccinationError } from "../../services/vaccinationService";
import { cardDoses, childState, fmtDate } from "../../pages/vaccination/vaccinationMeta";
import CardEntry from "../../pages/vaccination/CardEntry";
import { avatarGradient, initials } from "../../pages/gateRegister/helpers";

export default function PhoneGrowth({ meta, overview, error, onRetry, onChanged }) {
  const { t } = useTranslation("staff");
  const [view, setView] = useState("measure");

  if (error) return <div className="pu"><Problem text={error} onRetry={onRetry} /></div>;
  if (!meta || !overview) return <div className="pu"><GhostList /></div>;
  const attention = overview.children.filter(k => ["verify", "overdue", "due"].includes(childState(k))).length;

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

const PHONE_VIEWS = ["todo", "verify", "overdue", "due", "nocard"];
const IN_VIEW = {
  todo:    k => ["verify", "overdue", "due"].includes(childState(k)),
  verify:  k => k.toVerify?.length > 0,
  overdue: k => k.overdue.length > 0,
  due:     k => k.dueNow.length > 0,
  nocard:  k => !k.cardEntered && !!k.dob,
};
const RANK = { verify: 0, overdue: 1, due: 2, nocard: 3 };

/** The row's one line, in the staff's language: [text, className]. */
function lineOf(k, t) {
  switch (childState(k)) {
    case "verify":  return [k.toVerify.length === 1 ? t("growth.rowVerify", { name: k.toVerify[0].name }) : t("growth.rowVerifyMany", { count: k.toVerify.length }), "pu-note--wait"];
    case "overdue": return [t("growth.rowOverdue", { name: k.overdue[0].name }), "pu-note--bad"];
    case "due":     return [t("growth.rowDue", { name: k.dueNow[0].name }), "pu-note--wait"];
    case "nocard":  return [t("growth.cardNotEntered"), ""];
    default:        return ["", ""];
  }
}

function Vaccines({ meta, overview, t, onChanged }) {
  const [view, setView] = useState("todo");
  const [openId, setOpenId] = useState("");
  const [cardFor, setCardFor] = useState(null);
  const count = useMemo(() => Object.fromEntries(PHONE_VIEWS.map(v => [v, overview.children.filter(IN_VIEW[v]).length])), [overview]);
  const list = useMemo(() => overview.children.filter(IN_VIEW[view])
    .sort((a, b) => (RANK[childState(a)] ?? 9) - (RANK[childState(b)] ?? 9) || a.studentName.localeCompare(b.studentName)), [overview, view]);

  return (
    <>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "0 16px 8px" }} role="group" aria-label={t("growth.vaccines")}>
        {PHONE_VIEWS.map(v => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} style={view === v ? pillOn : pill}>
            {t(`growth.views.${v}`)} {count[v]}
          </button>
        ))}
      </div>
      {!list.length ? <Empty><p>{view === "todo" ? t("growth.allUpToDate") : t("growth.noneInView")}</p></Empty> : (
        <ul className="pu-list">
          {list.map(k => {
            const state = childState(k);
            const [line, tone] = lineOf(k, t);
            const act =
              state === "verify" && meta.can.approve ? { label: t("growth.verify"), yellow: true, go: () => setOpenId(k.studentId) }
              : state === "nocard" && meta.can.mark ? { label: t("growth.enterCard"), yellow: true, go: () => setCardFor(k) }
              : (state === "overdue" || state === "due") && meta.can.mark ? { label: t("growth.record"), go: () => setOpenId(k.studentId) }
              : { label: "›", go: () => setOpenId(k.studentId) };
            return (
              <li key={k.studentId} className="pu-row" style={{ gap: 10 }}>
                <span className="pu-ava" aria-hidden="true" style={{ background: avatarGradient(k.studentName), color: "#fff", fontWeight: 700 }}>{initials(k.studentName)}</span>
                <span className="pu-info" style={{ minWidth: 0 }}>
                  <span className="pu-name" style={blockLine}>{k.studentName}</span>
                  <span className={`pu-note ${tone}`} style={blockLine}>{line}</span>
                </span>
                <button type="button" onClick={act.go} style={act.yellow ? rowBtnY : rowBtn} aria-label={`${act.label}: ${k.studentName}`}>{act.label}</button>
              </li>
            );
          })}
        </ul>
      )}
      {openId && <ChildSheet studentId={openId} meta={meta} t={t} onClose={() => setOpenId("")} onChanged={onChanged} />}
      {cardFor && <CardSheet child={cardFor} meta={meta} t={t} onClose={() => setCardFor(null)} onChanged={onChanged} />}
    </>
  );
}

/** The card's words in the staff's language, for CardEntry. */
function cardLabels(t, approve) {
  return {
    hint: t("growth.card.hint"), hintSub: t("growth.card.hintSub"), tickAll: t("growth.card.tickAll"),
    notOnCard: t("growth.card.notOnCard"), optional: t("growth.card.optional"),
    ticked: n => t("growth.card.ticked", { count: n }), save: t("growth.card.save"), saving: "…",
    cancel: t("common:actions.cancel"), none: t("growth.card.none"),
    foot: approve ? t("growth.card.footVerified") : t("growth.card.footWaiting"),
  };
}

function CardSheet({ child, meta, t, onClose, onChanged }) {
  const { show: toast } = useToast();
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    try { setData(await vaccinationService.child(child.studentId)); setProblem(""); }
    catch (e) { setProblem(vaccinationError(e, t("growth.loadFailed"))); }
  }, [child.studentId, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  const labels = cardLabels(t, meta.can.approve);
  const save = async (doses, skipped) => {
    setSaving(true);
    try {
      await vaccinationService.saveCard(child.studentId, doses, skipped);
      toast(meta.can.approve ? t("growth.card.savedVerified") : t("growth.card.savedWaiting"), "success");
      onClose(); onChanged();
    } catch (e) { toast(vaccinationError(e, t("growth.saveFailed")), "error"); }
    finally { setSaving(false); }
  };
  return (
    <Sheet title={t("growth.enterCardOf", { name: child.studentName.split(" ")[0] })} onClose={onClose}>
      {problem ? <Problem text={problem} onRetry={load} /> : !data ? <GhostList /> : (
        <div style={{ padding: "0 16px 16px", maxHeight: "70vh", display: "flex", flexDirection: "column" }}>
          <CardEntry vaccines={data.vaccines} dob={data.child.dob} today={data.today} saving={saving} onSave={save} labels={labels} footNote={labels.foot} />
        </div>
      )}
    </Sheet>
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

  const [entering, setEntering] = useState(false);
  const open = (data?.vaccines || []).filter(v => ["overdue", "due", "reported"].includes(v.status));
  const reported = open.filter(v => v.status === "reported");
  const missing = cardDoses(data?.vaccines);
  const labels = cardLabels(t, meta.can.approve);
  return (
    <Sheet title={data?.child?.studentName || t("growth.vaccines")} onClose={onClose}>
      {data && !entering && (reported.length > 1 && meta.can.approve || missing.length > 1 && meta.can.mark) && (
        <div style={{ display: "flex", gap: 8, padding: "0 16px 8px" }}>
          {reported.length > 1 && meta.can.approve && (
            <button type="button" style={rowBtnY} disabled={!!busy} onClick={() => act("all", () => vaccinationService.verifyAll(studentId), t("growth.verified"))}>
              {t("growth.verifyAll", { count: reported.length })}
            </button>
          )}
          {missing.length > 1 && meta.can.mark && <button type="button" style={rowBtn} onClick={() => setEntering(true)}>{t("growth.enterCard")}</button>}
        </div>
      )}
      {problem ? <Problem text={problem} onRetry={load} /> : !data ? <GhostList /> : entering ? (
        <div style={{ padding: "0 16px 16px", maxHeight: "70vh", display: "flex", flexDirection: "column" }}>
          <CardEntry vaccines={data.vaccines} dob={data.child.dob} today={data.today} saving={busy === "card"} labels={labels} footNote={labels.foot}
            onCancel={() => setEntering(false)}
            onSave={(doses, skipped) => act("card", async () => { await vaccinationService.saveCard(studentId, doses, skipped); setEntering(false); },
              meta.can.approve ? t("growth.card.savedVerified") : t("growth.card.savedWaiting"))} />
        </div>
      ) : !open.length ? (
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
                  <button type="button" style={rowBtnY} disabled={!!busy} onClick={() => act(v.code, () => vaccinationService.verify(rec.id), t("growth.verified"))}>
                    {t("growth.verify")}
                  </button>
                ) : !rec && meta.can.mark ? (
                  <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input type="date" className="pu-field" style={{ width: 150 }} max={data.today} value={dates[v.code] || data.today}
                      onChange={e => setDates(d => ({ ...d, [v.code]: e.target.value }))} aria-label={t("growth.givenOn")} />
                    <button type="button" style={rowBtnY} disabled={!!busy}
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
const pill   = { fontSize: 13, fontWeight: 600, padding: "6px 11px", borderRadius: 999, border: "none", background: "var(--yd-soft)", color: "var(--yd-text)", font: "inherit" };
const pillOn = { ...pill, background: "var(--yd-charcoal, #0F172A)", color: "#fff" };
const rowBtn  = { flex: "none", height: 42, padding: "0 14px", borderRadius: 11, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", color: "var(--yd-text)", font: "inherit", fontWeight: 650, fontSize: 14, whiteSpace: "nowrap" };
const rowBtnY = { ...rowBtn, background: "#F4C400", borderColor: "#F4C400", color: "#0F172A" };
