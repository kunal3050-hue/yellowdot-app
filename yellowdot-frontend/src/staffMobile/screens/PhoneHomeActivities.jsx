/**
 * PhoneHomeActivities.jsx — Home activities as a phone screen: a class's week,
 * suggestions to add, writing one with worksheets, sending, and seeing which
 * families joined in. pages/homeActivities/HomeActivities.jsx owns the data
 * and actions.
 */
import { useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Empty, GhostList, PhoneTools, Problem, Sheet } from "../components/PhoneUI";
import { formatDay } from "../components/phoneFood";
import homeActivityService from "../../services/homeActivityService";
import ActivityForm from "../../pages/homeActivities/ActivityForm";
import Answers from "../../pages/homeActivities/Answers";
import { AREA, addDays } from "../../pages/lessonPlans/lessonMeta";
import { labelFor } from "../../i18n/values";

const stack = { display: "block" };
const withIcon = { display: "inline-flex", alignItems: "center", gap: 6 };

export default function PhoneHomeActivities({ meta, classId, setClassId, week, setWeek, data, error, busy, load, add, remove, send, mayRemove }) {
  const { t } = useTranslation("staff");
  const [open, setOpen] = useState(null);          // { kind: "activity" | "suggestion" | "form", item }
  const close = () => setOpen(null);

  if (error && !data) return <div className="pu"><Problem text={error} onRetry={load} /></div>;
  if (!meta) return <div className="pu"><GhostList /></div>;
  if (!meta.classes.length) return <div className="pu"><Empty><p>{t("homeAct.noClasses")}</p></Empty></div>;

  const drafts = (data?.activities || []).filter(a => a.status === "draft");
  const sent   = (data?.activities || []).filter(a => a.status === "sent");
  const areaName = id => (AREA[id] ? labelFor("area", id, AREA[id].label) : "");
  const why = b => (!b ? "" : b.kind === "activity" ? t("homeAct.follows", { title: b.text })
    : b.kind === "theme" ? t("homeAct.fits", { theme: b.text }) : areaName(b.text));
  const weekName = w => `${formatDay(w, { day: "numeric", month: "short" })} – ${formatDay(addDays(w, 5), { day: "numeric", month: "short" })}`;

  const row = (item, meta2, onClick) => (
    <li key={item.id} className="pu-row">
      <button type="button" className="pu-open" onClick={onClick}>
        <span aria-hidden="true" style={{ fontSize: 22, width: 32, textAlign: "center", flex: "0 0 auto" }}>{AREA[item.learningArea]?.emoji || "🏡"}</span>
        <span className="pu-info">
          <span className="pu-name" style={stack}>{item.title}</span>
          <span className="pu-meta" style={stack}>{meta2}</span>
        </span>
      </button>
    </li>
  );

  return (
    <div className="pu">
      <PhoneTools>
        {meta.classes.length > 1 && (
          <select className="pu-chip pu-chip--class pu-chip--set" value={classId} onChange={e => setClassId(e.target.value)} aria-label={t("homeAct.class")}>
            {meta.classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {meta.can.create && data && (
          <button type="button" className="pu-chip" style={withIcon} onClick={() => setOpen({ kind: "form", item: null })}><Plus size={14} aria-hidden="true" /> {t("homeAct.writeOwn")}</button>
        )}
      </PhoneTools>

      {week && (
        <div className="pu-body" style={{ display: "flex", alignItems: "center", gap: 8, paddingBottom: 0 }}>
          <button type="button" className="pu-more" onClick={() => setWeek(addDays(week, -7))} aria-label={t("homeAct.prevWeek")}><ChevronLeft size={18} /></button>
          <div style={{ flex: 1, textAlign: "center" }}>
            <b>{week === meta.week ? t("homeAct.thisWeek") : weekName(week)}</b>
            {data?.theme && <div style={{ fontSize: 13, color: "var(--yd-text-muted)" }}>{data.theme}</div>}
          </div>
          <button type="button" className="pu-more" onClick={() => setWeek(addDays(week, 7))} aria-label={t("homeAct.nextWeek")}><ChevronRight size={18} /></button>
        </div>
      )}

      {!data ? <GhostList /> : (
        <>
          {!data.activities.length && <Empty><p>{t("homeAct.empty", { className: data.className })}</p></Empty>}
          {drafts.length > 0 && <p className="pu-group">{t("homeAct.notSent")}</p>}
          {drafts.length > 0 && <ul className="pu-list">{drafts.map(a => row(a, [areaName(a.learningArea), a.files.length ? t("homeAct.fileCount", { count: a.files.length }) : ""].filter(Boolean).join(" · "), () => setOpen({ kind: "activity", item: a })))}</ul>}
          {sent.length > 0 && <p className="pu-group">{t("homeAct.withFamilies")}</p>}
          {sent.length > 0 && <ul className="pu-list">{sent.map(a => row(a, t("homeAct.doneOf", { done: a.counts.done, total: data.childCount }), () => setOpen({ kind: "activity", item: a })))}</ul>}
          {meta.can.create && data.suggestions.length > 0 && (
            <>
              <p className="pu-group">{t("homeAct.suggestions")}</p>
              <ul className="pu-list">{data.suggestions.map(s => row(s, why(s.because) || areaName(s.learningArea), () => setOpen({ kind: "suggestion", item: s })))}</ul>
            </>
          )}
        </>
      )}

      {meta.can.edit && drafts.length > 0 && (
        <div className="pu-body" style={{ position: "sticky", bottom: -16, paddingTop: 8, paddingBottom: 8, background: "var(--yd-bg, var(--yd-surface))" }}>
          <button type="button" className="pu-act pu-act--in" style={{ width: "100%", minHeight: 48 }} disabled={!!busy} onClick={send}>
            {busy === "send" ? "…" : t("homeAct.sendCount", { count: drafts.length })}
          </button>
        </div>
      )}

      {open?.kind === "form" && (
        <Sheet title={t(open.item ? "homeAct.change" : "homeAct.writeOwn")} onClose={() => { close(); load(); }}>
          <div className="pu-body">
            <ActivityForm activity={open.item} classId={classId} week={data.week} maxFiles={meta.maxFiles}
              onCancel={() => { close(); load(); }} onSaved={() => { close(); load(); }} />
          </div>
        </Sheet>
      )}

      {open && open.kind !== "form" && (
        <Sheet title={open.item.title} onClose={() => { close(); if (open.item.status === "sent") load(); }}>
          <div className="pu-body" style={{ display: "grid", gap: 12 }}>
            <p className="pu-soft">{[areaName(open.item.learningArea), open.item.durationMins ? t("homeAct.mins", { count: open.item.durationMins }) : ""].filter(Boolean).join(" · ")}</p>
            {open.item.materials && <div><h3 style={{ margin: 0 }}>{t("homeAct.materials")}</h3><p>{open.item.materials}</p></div>}
            <div><h3 style={{ margin: 0 }}>{t("homeAct.steps")}</h3><p>{open.item.steps}</p></div>
            {(open.item.files || []).map(f => (
              <button key={f.id} type="button" className="pu-act pu-act--plain" style={withIcon} onClick={() => homeActivityService.openFile(open.item.id, f)}><FileText size={16} aria-hidden="true" /> {f.fileName}</button>
            ))}
            {open.kind === "suggestion" ? (
              <button type="button" className="pu-act pu-act--in" style={{ minHeight: 48 }} disabled={!!busy} onClick={async () => { if (await add(open.item)) close(); }}>{t("homeAct.addToWeek")}</button>
            ) : (
              <div style={{ display: "flex", gap: 8 }}>
                {meta.can.edit && <button type="button" className="pu-act pu-act--plain" onClick={() => setOpen({ kind: "form", item: open.item })}>{t("homeAct.change")}</button>}
                {mayRemove(open.item) && <button type="button" className="pu-act pu-act--plain" onClick={() => { const a = open.item; close(); remove(a); }}>{t("homeAct.remove")}</button>}
              </div>
            )}
            {open.item.status === "sent" && <Answers activityId={open.item.id} canReply={meta.can.edit} />}
          </div>
        </Sheet>
      )}
    </div>
  );
}
