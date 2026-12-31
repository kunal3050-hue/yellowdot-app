/**
 * CourseEditor.jsx — a training's own course: lessons (text, a video link, a
 * PDF or picture) and a quiz. Passing it writes the employee's record.
 * A lesson's file is added after the course is saved, so it has an id.
 */
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button, Input, Modal } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import { FILE_ACCEPT, area, errorBox, h3, muted, panel } from "./trainingMeta";

let n = 0;
const key = () => `k${(n += 1)}`;
const withKeys = c => ({
  published: false, passMark: 80, ...c,
  lessons: (c?.lessons || []).map(l => ({ ...l, key: l.id })),
  questions: (c?.questions || []).map(q => ({ ...q, key: q.id })),
});
const newLesson = () => ({ key: key(), title: "", text: "", videoUrl: "", file: null });
const newQuestion = () => ({ key: key(), text: "", options: ["", ""], answer: 0 });

export default function CourseEditor({ training, meta, toast, onClose }) {
  const [c, setC] = useState(() => {
    const start = withKeys(training.course);
    return start.lessons.length ? start : { ...start, lessons: [newLesson()] };
  });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const change = fn => { setDirty(true); setC(fn); };
  const patch = (list, k, p) => change(x => ({ ...x, [list]: x[list].map(i => (i.key === k ? { ...i, ...p } : i)) }));
  const drop = (list, k) => change(x => ({ ...x, [list]: x[list].filter(i => i.key !== k) }));
  const add = (list, item) => change(x => ({ ...x, [list]: [...x[list], item] }));
  const swap = (i, by) => change(x => { const lessons = [...x.lessons]; [lessons[i], lessons[i + by]] = [lessons[i + by], lessons[i]]; return { ...x, lessons }; });

  /** Saves, with any files picked since. Returns whether everything went through. */
  const save = async published => {
    setSaving(true); setError("");
    try {
      const files = c.lessons.map(l => l.pick || null);
      const body = {
        published, passMark: Number(c.passMark),
        lessons: c.lessons.map(({ id, title, text, videoUrl, removeFile }) => ({ id, title, text, videoUrl, removeFile })),
        questions: c.questions.map(({ id, text, options, answer }) => ({ id, text, options, answer })),
      };
      let t = await trainingService.saveCourse(training.id, body);
      const ids = t.course.lessons.map(l => l.id);
      const failed = [];
      for (const [i, file] of files.entries()) {
        if (!file) continue;
        try { t = await trainingService.uploadLessonFile(training.id, ids[i], file); }
        catch (e) { failed.push(`Lesson ${i + 1}: ${trainingError(e)}`); }
      }
      setC(withKeys(t.course)); setDirty(false);
      if (failed.length) { setError(`The course is saved, but a file was not added. ${failed.join(" ")}`); return; }
      toast(published ? "Course saved. Staff can take it now." : "Course saved as a draft.", "success");
      onClose();
    } catch (e) { setError(trainingError(e)); }
    finally { setSaving(false); }
  };
  const close = () => { if (!dirty || window.confirm("Close without saving your changes?")) onClose(); };

  return (
    <Modal isOpen onClose={close} size="xl" title={`Course: ${training.name}`} closeOnBackdrop={false}
      footer={<>
        <Button variant="ghost" onClick={close}>Close</Button>
        <Button variant="outline" disabled={saving} onClick={() => save(false)}>{c.published ? "Save and close to staff" : "Save draft"}</Button>
        <Button variant="primary" loading={saving} onClick={() => save(true)}>{c.published ? "Save" : "Save and open to staff"}</Button>
      </>}>
      {error && <div style={errorBox} role="alert">{error}</div>}
      <h3 style={h3}>Lessons</h3>
      <div style={{ display: "grid", gap: 10 }}>
        {c.lessons.map((l, i) => (
          <div key={l.key} style={{ ...panel, display: "grid", gap: 10 }}>
            <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
              <div style={{ flex: 1 }}><Input label={`Lesson ${i + 1}`} id={`ls-t-${l.key}`} maxLength={120} placeholder="Title" value={l.title} onChange={e => patch("lessons", l.key, { title: e.target.value })} /></div>
              <Button size="sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => swap(i, -1)}><ArrowUp size={14} /></Button>
              <Button size="sm" variant="ghost" aria-label="Move down" disabled={i === c.lessons.length - 1} onClick={() => swap(i, 1)}><ArrowDown size={14} /></Button>
              <Button size="sm" variant="ghost" aria-label={`Remove lesson ${i + 1}`} onClick={() => drop("lessons", l.key)}><Trash2 size={14} /></Button>
            </div>
            <textarea className="yd-input" rows={4} maxLength={8000} style={area} aria-label={`Text of lesson ${i + 1}`} placeholder="What staff should read" value={l.text} onChange={e => patch("lessons", l.key, { text: e.target.value })} />
            <Input label="Video link (optional)" id={`ls-v-${l.key}`} maxLength={300} placeholder="https://youtu.be/…" value={l.videoUrl} onChange={e => patch("lessons", l.key, { videoUrl: e.target.value })} />
            <div style={{ fontSize: 13 }}>
              {l.file && !l.removeFile && !l.pick
                ? <span>{l.file.name || "File attached"} <Button size="xs" variant="ghost" onClick={() => patch("lessons", l.key, { removeFile: true })}>Remove</Button></span>
                : <label style={muted}>PDF or picture (optional, up to 10 MB) <input type="file" accept={FILE_ACCEPT} style={{ marginLeft: 8 }} onChange={e => patch("lessons", l.key, { pick: e.target.files?.[0] || null })} /></label>}
            </div>
          </div>
        ))}
      </div>
      {c.lessons.length < meta.maxLessons && <Button size="sm" variant="ghost" leftIcon={<Plus size={14} />} style={{ marginTop: 8 }} onClick={() => add("lessons", newLesson())}>Add a lesson</Button>}

      <h3 style={{ ...h3, marginTop: 20 }}>Quiz</h3>
      <div style={{ width: 200, marginBottom: 10 }}><Input label="Pass mark (%)" id="ce-pass" type="number" min={1} max={100} value={c.passMark} onChange={e => { const { value } = e.target; change(x => ({ ...x, passMark: value })); }} /></div>
      <div style={{ display: "grid", gap: 10 }}>
        {c.questions.map((q, i) => (
          <div key={q.key} style={{ ...panel, display: "grid", gap: 8 }}>
            <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
              <div style={{ flex: 1 }}><Input label={`Question ${i + 1}`} id={`qu-${q.key}`} maxLength={300} value={q.text} onChange={e => patch("questions", q.key, { text: e.target.value })} /></div>
              <Button size="sm" variant="ghost" aria-label={`Remove question ${i + 1}`} onClick={() => drop("questions", q.key)}><Trash2 size={14} /></Button>
            </div>
            <span style={{ ...muted, fontSize: 12 }}>Mark the right answer.</span>
            {q.options.map((o, k) => (
              <div key={k} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <input type="radio" name={`right-${q.key}`} checked={q.answer === k} aria-label={`Answer ${k + 1} is right`} onChange={() => patch("questions", q.key, { answer: k })} />
                <div style={{ flex: 1 }}><Input aria-label={`Question ${i + 1}, answer ${k + 1}`} maxLength={160} placeholder={`Answer ${k + 1}`} value={o}
                  onChange={e => patch("questions", q.key, { options: q.options.map((x, m) => (m === k ? e.target.value : x)) })} /></div>
                {q.options.length > 2 && <Button size="xs" variant="ghost" aria-label={`Remove answer ${k + 1}`}
                  onClick={() => patch("questions", q.key, { options: q.options.filter((_, m) => m !== k), answer: q.answer === k ? 0 : q.answer > k ? q.answer - 1 : q.answer })}><Trash2 size={13} /></Button>}
              </div>
            ))}
            {q.options.length < 5 && <div><Button size="xs" variant="ghost" onClick={() => patch("questions", q.key, { options: [...q.options, ""] })}>Add an answer</Button></div>}
          </div>
        ))}
      </div>
      {c.questions.length < meta.maxQuestions && <Button size="sm" variant="ghost" leftIcon={<Plus size={14} />} style={{ marginTop: 8 }} onClick={() => add("questions", newQuestion())}>Add a question</Button>}
      <p style={{ ...muted, marginTop: 14 }}>Staff can try the quiz as often as they need. Passing puts the training on their record straight away.</p>
    </Modal>
  );
}
