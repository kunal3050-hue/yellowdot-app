/**
 * PhoneTraining.jsx — My training as a phone screen: what I must have and
 * when it runs out, courses to take, sessions I am invited to, and my
 * records with certificates. Managing training is on a computer
 * (pages/staffTraining/StaffTraining.jsx).
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Chip, Empty, GhostList, PhoneTools, Problem, Sheet } from "../components/PhoneUI";
import { useToast } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import CoursePlayer from "../../pages/staffTraining/CoursePlayer";
import SendInForm from "../../pages/staffTraining/SendInForm";
import { STATE, certName, fmtDay, fmtTime, saveBlob, useMyTraining } from "../../pages/staffTraining/trainingMeta";

export default function PhoneTraining() {
  const { t, i18n } = useTranslation("staff");
  const { show: toast } = useToast();
  const { data, error, load } = useMyTraining();
  const [tab, setTab] = useState("required");
  const [course, setCourse] = useState(null);
  const [sending, setSending] = useState(null);
  const day = iso => fmtDay(iso, i18n.language);

  if (error) return <div className="pu"><Problem text={trainingError(error, t("training.loadFailed"))} onRetry={load} /></div>;
  if (!data) return <div className="pu"><GhostList /></div>;

  const download = async r => {
    try { saveBlob(await trainingService.certificate(r.id), certName(r)); }
    catch (e) { toast(trainingError(e, t("training.loadFailed")), "error"); }
  };
  const takeBack = async r => {
    if (!window.confirm(t("training.takeBackAsk"))) return;
    try { await trainingService.takeBack(r.id); load(); }
    catch (e) { toast(trainingError(e, t("training.saveFailed")), "error"); }
  };
  const due = data.required.filter(r => ["missing", "expired", "expiring"].includes(r.state));
  const row = (key, title, metas, action) => (
    <li key={key} className="pu-row" style={{ alignItems: "flex-start", paddingRight: 16 }}>
      <span className="pu-info" style={{ whiteSpace: "normal" }}>
        <span className="pu-name" style={{ display: "block", whiteSpace: "normal" }}>{title}</span>
        {metas.filter(Boolean).map((m, i) => <span key={i} className="pu-meta" style={{ display: "block", whiteSpace: "normal", color: m.color }}>{m.text || m}</span>)}
      </span>
      {action}
    </li>
  );

  return (
    <div className="pu">
      <PhoneTools>
        <Chip label={t("training.required")} count={due.length} alert={due.some(r => r.state !== "expiring")} active={tab === "required"} onClick={() => setTab("required")} />
        <Chip label={t("training.sessions")} count={data.sessions.length} active={tab === "sessions"} onClick={() => setTab("sessions")} />
        <Chip label={t("training.courses")} count={data.courses.length} active={tab === "courses"} onClick={() => setTab("courses")} />
        <Chip label={t("training.myRecords")} count={data.records.length} active={tab === "records"} onClick={() => setTab("records")} />
      </PhoneTools>

      {!data.linked ? <Empty><p>{t("training.notLinked")}</p></Empty>
        : tab === "required" ? (!data.required.length ? <Empty><p>{t("training.noneRequired")}</p></Empty> : (
          <ul className="pu-list">
            {data.required.map(r => row(r.trainingId, r.name, [
              { text: t(`training.state.${r.state}`), color: STATE[r.state].color },
              r.expiresOn && t(r.state === "expired" ? "training.ranOut" : "training.validUntil", { date: day(r.expiresOn) }),
              r.notes,
            ], r.state !== "valid" && (
              <span style={{ display: "flex", gap: 6, flexDirection: "column" }}>
                {r.hasCourse && <button className="pu-act pu-act--in" onClick={() => setCourse(r)}>{t("training.takeCourse")}</button>}
                {!r.waiting && <button className="pu-act pu-act--plain" onClick={() => setSending(r.trainingId)}>{t("training.sendIn")}</button>}
              </span>
            )))}
          </ul>
        ))
        : tab === "sessions" ? (!data.sessions.length ? <Empty><p>{t("training.noSessions")}</p></Empty> : (
          <ul className="pu-list">
            {data.sessions.map(s => row(s.id, s.trainingName, [`${day(s.date)}, ${fmtTime(s.startTime)}${s.endTime ? ` – ${fmtTime(s.endTime)}` : ""}`, [s.place, s.trainer].filter(Boolean).join(" · "), s.notes]))}
          </ul>
        ))
        : tab === "courses" ? (!data.courses.length ? <Empty><p>{t("training.noCourses")}</p></Empty> : (
          <ul className="pu-list">
            {data.courses.map(c => row(c.trainingId, c.name, [t("training.courseSize", { lessons: c.lessons, questions: c.questions })],
              <button className="pu-act pu-act--in" onClick={() => setCourse(c)}>{t("training.takeCourse")}</button>))}
          </ul>
        ))
        : (
          <>
            {data.trainings.length > 0 && <div style={{ padding: "12px 16px 4px" }}><button className="pu-act pu-act--in" onClick={() => setSending("")}>{t("training.sendIn")}</button></div>}
            {!data.records.length ? <Empty><p>{t("training.noRecords")}</p></Empty> : (
              <ul className="pu-list">
                {data.records.map(r => row(r.id, r.trainingName, [
                  t(`training.status.${r.status}`) + (r.rejectReason ? `: ${r.rejectReason}` : ""),
                  t("training.doneOn", { date: day(r.completedOn) }), r.expiresOn && t("training.validUntil", { date: day(r.expiresOn) }),
                ], (
                  <span style={{ display: "flex", gap: 6, flexDirection: "column" }}>
                    {r.certificate && <button className="pu-act pu-act--plain" onClick={() => download(r)}>{t("training.certificate")}</button>}
                    {r.status !== "verified" && <button className="pu-act pu-act--plain" onClick={() => takeBack(r)}>{t("training.takeBack")}</button>}
                  </span>
                )))}
              </ul>
            )}
          </>
        )}

      {course && <Sheet title={course.name} onClose={() => setCourse(null)}><div className="pu-body"><CoursePlayer trainingId={course.trainingId} onPassed={load} onClose={() => setCourse(null)} /></div></Sheet>}
      {sending !== null && <Sheet title={t("training.sendIn")} onClose={() => setSending(null)}><div className="pu-body"><SendInForm trainings={data.trainings} trainingId={sending} toast={toast} onDone={() => { setSending(null); load(); }} /></div></Sheet>}
    </div>
  );
}
