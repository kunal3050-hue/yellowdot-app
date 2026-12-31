/**
 * CoursePlayer.jsx — take a course: one lesson at a time, then the quiz.
 * Used in a dialog on a computer and in a sheet on the phone. The server
 * marks the quiz; right answers never reach this page.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, useToast } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import { errorBox, fmtDay, muted, saveBlob, youtubeId } from "./trainingMeta";

export default function CoursePlayer({ trainingId, onPassed, onClose }) {
  const { t, i18n } = useTranslation("staff");
  const [course, setCourse] = useState(null);
  const [error, setError] = useState("");
  const [step, setStep] = useState(0);                 // lessons, then the quiz
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try { setCourse(await trainingService.course(trainingId)); }
    catch (e) { setError(trainingError(e, t("training.loadFailed"))); }
  }, [trainingId, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  if (!course) return error ? <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>{t("common:actions.retry")}</Button></div> : <p style={muted}>…</p>;

  const lesson = course.lessons[step];
  const submit = async () => {
    setBusy(true); setError("");
    try {
      const r = await trainingService.submitQuiz(trainingId, answers);
      setResult(r);
      if (r.passed) onPassed();
    } catch (e) { setError(trainingError(e, t("training.saveFailed"))); }
    finally { setBusy(false); }
  };

  if (result?.passed) {
    return (
      <div style={{ textAlign: "center", padding: "16px 0" }}>
        <h3 style={{ fontSize: 20, margin: "0 0 8px", color: "var(--yd-success)" }}>{t("training.passed")}</h3>
        <p style={text}>{t("training.score", { score: result.score })}</p>
        <p style={muted}>{result.expiresOn ? t("training.validUntil", { date: fmtDay(result.expiresOn, i18n.language) }) : t("training.onRecord")}</p>
        <Button variant="primary" onClick={onClose}>{t("common:actions.close")}</Button>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14 }}>
      <p style={{ ...muted, margin: 0 }}>{lesson ? t("training.lessonOf", { number: step + 1, total: course.lessons.length }) : t("training.quizIntro", { mark: course.passMark })}</p>
      {lesson ? <Lesson key={lesson.id} trainingId={trainingId} lesson={lesson} /> : (
        <>
          {result && <div style={{ ...errorBox, margin: 0 }} role="alert">{t("training.failed", { score: result.score, mark: result.passMark })}</div>}
          {course.questions.map((q, i) => {
            const wrong = result?.wrong.includes(q.id);
            return (
              <fieldset key={q.id} style={{ border: `1px solid ${wrong ? "var(--yd-danger)" : "var(--yd-border)"}`, borderRadius: 10, padding: "10px 12px", margin: 0, minWidth: 0 }}>
                <legend style={{ fontSize: 14, fontWeight: 600, padding: "0 4px", color: "var(--yd-charcoal)" }}>{i + 1}. {q.text}</legend>
                {q.options.map((o, n) => (
                  <label key={n} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 4px", fontSize: 14, cursor: "pointer" }}>
                    <input type="radio" name={q.id} checked={answers[q.id] === n} onChange={() => setAnswers(a => ({ ...a, [q.id]: n }))} style={{ width: 18, height: 18, flex: "none" }} />
                    {o}
                  </label>
                ))}
                {wrong && <p style={{ ...muted, color: "var(--yd-danger)", margin: "4px 0 0" }}>{t("training.wrongAnswer")}</p>}
              </fieldset>
            );
          })}
        </>
      )}
      {error && <div style={{ ...errorBox, margin: 0 }} role="alert">{error}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "space-between" }}>
        <Button variant="ghost" disabled={step === 0} onClick={() => setStep(s => s - 1)}>{t("training.back")}</Button>
        {lesson ? <Button variant="primary" onClick={() => setStep(s => s + 1)}>{step === course.lessons.length - 1 ? t("training.startQuiz") : t("training.next")}</Button>
          : <Button variant="primary" loading={busy} disabled={course.questions.some(q => answers[q.id] === undefined)} onClick={submit}>{t("training.submit")}</Button>}
      </div>
    </div>
  );
}

function Lesson({ trainingId, lesson }) {
  const { t } = useTranslation("staff");
  const { show: toast } = useToast();
  const [image, setImage] = useState("");
  const isImage = lesson.file?.contentType.startsWith("image/");

  useEffect(() => {
    if (!isImage) return undefined;
    let url = "", gone = false;
    trainingService.lessonFile(trainingId, lesson.id)
      .then(blob => { if (!gone) { url = URL.createObjectURL(blob); setImage(url); } })
      .catch(() => { /* the lesson still reads without its picture */ });
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [trainingId, lesson.id, isImage]);

  const video = youtubeId(lesson.videoUrl);
  const download = async () => {
    try { saveBlob(await trainingService.lessonFile(trainingId, lesson.id), lesson.file.name || `${lesson.title}.pdf`); }
    catch (e) { toast(trainingError(e, t("training.loadFailed")), "error"); }
  };
  return (
    <article style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <h3 style={{ fontSize: 17, fontWeight: 700, margin: 0, color: "var(--yd-charcoal)" }}>{lesson.title}</h3>
      {video ? (
        <iframe title={lesson.title} src={`https://www.youtube-nocookie.com/embed/${video}`} allow="fullscreen; picture-in-picture" allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin" style={{ width: "100%", aspectRatio: "16 / 9", border: 0, borderRadius: 10 }} />
      ) : lesson.videoUrl && <a href={lesson.videoUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: 14 }}>{t("training.watchVideo")}</a>}
      {image && <img src={image} alt="" style={{ maxWidth: "100%", borderRadius: 10 }} />}
      {lesson.text && <p style={text}>{lesson.text}</p>}
      {lesson.file && !isImage && <div><Button size="sm" variant="outline" onClick={download}>{t("training.openFile")}</Button></div>}
    </article>
  );
}

const text = { fontSize: 14.5, lineHeight: 1.65, whiteSpace: "pre-wrap", margin: 0, color: "var(--yd-charcoal)" };
