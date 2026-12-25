/** MyTraining.jsx — the My training tab on a computer (phone: staffMobile/screens/PhoneTraining.jsx). */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge, Button, Modal } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import CoursePlayer from "./CoursePlayer";
import SendInForm from "./SendInForm";
import { RECORD_STATUS, STATE, certName, empty, errorBox, fmtDay, fmtTime, h3, muted, panel, saveBlob, useMyTraining } from "./trainingMeta";

export default function MyTraining({ toast }) {
  const { t, i18n } = useTranslation("staff");
  const day = iso => fmtDay(iso, i18n.language);
  const { data, error, load } = useMyTraining();
  const [course, setCourse] = useState(null);          // { trainingId, name }
  const [sending, setSending] = useState(null);        // training id, or "" for any

  if (error) return <div style={errorBox}>{trainingError(error, t("training.loadFailed"))} <Button size="xs" variant="ghost" onClick={load}>{t("common:actions.retry")}</Button></div>;
  if (!data) return <p style={muted}>…</p>;
  const other = data.courses.filter(c => !data.required.some(r => r.trainingId === c.trainingId));

  const takeBack = async r => {
    if (!window.confirm(t("training.takeBackAsk"))) return;
    try { await trainingService.takeBack(r.id); load(); }
    catch (e) { toast(trainingError(e), "error"); }
  };
  const download = async r => {
    try { saveBlob(await trainingService.certificate(r.id), certName(r)); }
    catch (e) { toast(trainingError(e), "error"); }
  };

  return (
    <div style={{ display: "grid", gap: 22, maxWidth: 860 }}>
      {!data.linked && <div style={{ ...panel, ...muted }}>{t("training.notLinked")}</div>}
      {data.sessions.length > 0 && (
        <section>
          <h3 style={h3}>{t("training.sessions")}</h3>
          <div style={{ display: "grid", gap: 8 }}>
            {data.sessions.map(s => (
              <div key={s.id} style={panel}>
                <strong style={name}>{s.trainingName}</strong>
                <div style={muted}>{[day(s.date), fmtTime(s.startTime) + (s.endTime ? ` – ${fmtTime(s.endTime)}` : ""), s.place, s.trainer].filter(Boolean).join(" · ")}</div>
                {s.notes && <div style={{ ...muted, whiteSpace: "pre-wrap" }}>{s.notes}</div>}
              </div>
            ))}
          </div>
        </section>
      )}
      {data.linked && (
        <section>
          <h3 style={h3}>{t("training.required")}</h3>
          {!data.required.length ? <div style={empty}>{t("training.noneRequired")}</div> : (
            <div style={{ display: "grid", gap: 8 }}>
              {data.required.map(r => (
                <div key={r.trainingId} style={{ ...panel, display: "flex", gap: 12, alignItems: "center" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}><strong style={name}>{r.name}</strong><Badge variant={STATE[r.state].variant}>{t(`training.state.${r.state}`)}</Badge></div>
                    <div style={muted}>{[r.expiresOn && t(r.state === "expired" ? "training.ranOut" : "training.validUntil", { date: day(r.expiresOn) }), r.notes].filter(Boolean).join(" · ")}</div>
                  </div>
                  {r.hasCourse && <Button size="sm" variant={r.state === "valid" ? "ghost" : "primary"} onClick={() => setCourse(r)}>{t("training.takeCourse")}</Button>}
                  {!r.waiting && r.state !== "valid" && <Button size="sm" variant="outline" onClick={() => setSending(r.trainingId)}>{t("training.sendIn")}</Button>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {data.linked && other.length > 0 && (
        <section>
          <h3 style={h3}>{t("training.otherCourses")}</h3>
          <div style={{ display: "grid", gap: 8 }}>
            {other.map(c => (
              <div key={c.trainingId} style={{ ...panel, display: "flex", gap: 12, alignItems: "center" }}>
                <div style={{ flex: 1 }}><strong style={name}>{c.name}</strong><div style={muted}>{t("training.courseSize", { lessons: c.lessons, questions: c.questions })}</div></div>
                <Button size="sm" variant="outline" onClick={() => setCourse(c)}>{t("training.takeCourse")}</Button>
              </div>
            ))}
          </div>
        </section>
      )}
      {data.linked && (
        <section>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
            <h3 style={{ ...h3, margin: 0 }}>{t("training.myRecords")}</h3>
            {data.trainings.length > 0 && <Button size="sm" variant="ghost" style={{ marginLeft: "auto" }} onClick={() => setSending("")}>{t("training.sendIn")}</Button>}
          </div>
          {!data.records.length ? <div style={empty}>{t("training.noRecords")}</div> : (
            <div style={{ display: "grid", gap: 8 }}>
              {data.records.map(r => (
                <div key={r.id} style={{ ...panel, display: "flex", gap: 12, alignItems: "center" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}><strong style={name}>{r.trainingName}</strong><Badge variant={RECORD_STATUS[r.status].variant}>{t(`training.status.${r.status}`)}</Badge></div>
                    <div style={muted}>{[t("training.doneOn", { date: day(r.completedOn) }), r.expiresOn && t("training.validUntil", { date: day(r.expiresOn) }), r.provider].filter(Boolean).join(" · ")}</div>
                    {r.rejectReason && <div style={{ ...muted, color: "var(--yd-danger)" }}>{r.rejectReason}</div>}
                  </div>
                  {r.certificate && <Button size="sm" variant="ghost" onClick={() => download(r)}>{t("training.certificate")}</Button>}
                  {r.status !== "verified" && <Button size="sm" variant="ghost" onClick={() => takeBack(r)}>{t("training.takeBack")}</Button>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
      {course && <Modal isOpen onClose={() => setCourse(null)} size="wide" title={course.name} footer={null} closeOnBackdrop={false}><CoursePlayer trainingId={course.trainingId} onPassed={load} onClose={() => setCourse(null)} /></Modal>}
      {sending !== null && <Modal isOpen onClose={() => setSending(null)} title={t("training.sendIn")} footer={null}><SendInForm trainings={data.trainings} trainingId={sending} toast={toast} onDone={() => { setSending(null); load(); }} /></Modal>}
    </div>
  );
}

const name = { fontSize: 14, color: "var(--yd-charcoal)" };
