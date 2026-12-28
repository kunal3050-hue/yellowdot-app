/**
 * OpeningJobs.jsx — the jobs to finish before a centre opens. Each change is saved as it is made.
 * A job is not disabled while another save runs: leaving a note saves it, and
 * the click that left it must still count. The page sends saves one by one.
 */
import { useState } from "react";
import { X } from "lucide-react";
import { Badge, Button, Input } from "../../components/ui";
import { enquiries as api } from "../../services/franchiseService";
import { card, muted, fmtDate, dateInput } from "../reportCenter/reportUtils";

export default function OpeningJobs({ e, busy, run, changeDate }) {
  const [onlyLeft, setOnlyLeft] = useState(false);
  const [text, setText] = useState("");
  const [due, setDue] = useState(e.opening.date);
  const { date, done, total, late } = e.opening;
  const locked = !!e.closed;
  const sections = [...new Set(e.tasks.map(t => t.section))]
    .map(name => ({ name, tasks: e.tasks.filter(t => t.section === name) }))
    .map(s => ({ ...s, left: s.tasks.filter(t => !t.doneOn).length, shown: s.tasks.filter(t => !onlyLeft || !t.doneOn) }))
    .filter(s => s.shown.length);

  async function add(ev) {
    ev.preventDefault();
    if (await run(() => api.addTask(e.enquiryId, { text, dueDate: due }))) setText("");
  }
  return (
    <section style={{ ...card, padding: 16 }} aria-label="Opening jobs">
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
        <div style={{ flex: "1 1 260px" }}>
          <h2 style={{ fontSize: 15, margin: 0 }}>{e.stage === "live" ? "Opening jobs" : `Opens ${fmtDate(date)}`}</h2>
          <div style={muted}>{done} of {total} jobs done {late > 0 && <Badge variant="danger">{late} late</Badge>}</div>
        </div>
        <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}><input type="checkbox" checked={onlyLeft} onChange={x => setOnlyLeft(x.target.checked)} />Only what is left</label>
        {!locked && e.stage === "opening" && <Button size="sm" onClick={changeDate} disabled={busy}>Change opening day</Button>}
      </div>
      <div role="progressbar" aria-label="Jobs done" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} style={{ height: 6, borderRadius: 3, background: "var(--yd-border)", overflow: "hidden", marginBottom: 14 }}>
        <div style={{ height: "100%", width: `${total ? (done / total) * 100 : 0}%`, background: "var(--yd-success)" }} />
      </div>
      {onlyLeft && sections.length === 0 && <p style={muted}>Every job is done.</p>}
      {sections.map(s => (
        <div key={s.name} style={{ marginBottom: 14 }}>
          <h3 style={{ fontSize: 13, margin: "0 0 4px" }}>{s.name} <span style={{ ...muted, fontWeight: 400 }}>{s.left ? `${s.left} left` : "all done"}</span></h3>
          {s.shown.map(t => <Job key={`${t.id}|${t.dueDate}`} t={t} locked={locked}
            save={body => run(() => api.saveTask(e.enquiryId, t.id, body))}
            remove={() => window.confirm(`Remove “${t.text}” from this centre?`) && run(() => api.removeTask(e.enquiryId, t.id))} />)}
        </div>
      ))}
      {!locked && (
        <form onSubmit={add} style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", borderTop: "1px solid var(--yd-border)", paddingTop: 14 }}>
          <div style={{ flex: "1 1 260px" }}><Input label="Add a job for this centre" value={text} maxLength={200} onChange={x => setText(x.target.value)} /></div>
          <div style={{ width: 170 }}><Input label="Due" type="date" value={due} onChange={x => setDue(x.target.value)} /></div>
          <Button type="submit" disabled={busy || !text.trim() || !due}>Add</Button>
        </form>
      )}
    </section>
  );
}

function Job({ t, locked, save, remove }) {
  const [note, setNote] = useState(t.note);
  const [due, setDue] = useState(t.dueDate);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 1.4fr) minmax(140px, 1fr) 160px 32px", gap: 10, alignItems: "center", padding: "6px 0", borderTop: "1px solid var(--yd-border)", fontSize: 14 }}>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <input type="checkbox" checked={!!t.doneOn} disabled={locked} onChange={x => save({ done: x.target.checked })} style={{ marginTop: 3 }} />
        <span style={t.doneOn ? { color: "var(--yd-text-muted)" } : undefined}>{t.text}</span>
      </label>
      <input className="yd-input" aria-label={`Note for ${t.text}`} placeholder="Note" maxLength={300} value={note} disabled={locked}
        onChange={x => setNote(x.target.value)} onBlur={() => note.trim() !== t.note && save({ note })} onKeyDown={x => x.key === "Enter" && x.currentTarget.blur()} />
      {t.doneOn ? <span style={muted}>Done {fmtDate(t.doneOn)}</span> : (
        <input type="date" aria-label={`Due date for ${t.text}`} value={due} disabled={locked} title={t.late ? "Late" : undefined}
          onChange={x => setDue(x.target.value)} onBlur={() => (due ? due !== t.dueDate && save({ dueDate: due }) : setDue(t.dueDate))} style={{ ...dateInput, ...(t.late ? { color: "var(--yd-danger)", borderColor: "var(--yd-danger)" } : {}) }} />
      )}
      {!locked && <Button size="xs" variant="ghost" onClick={remove} aria-label={`Remove ${t.text}`}><X size={13} /></Button>}
    </div>
  );
}
