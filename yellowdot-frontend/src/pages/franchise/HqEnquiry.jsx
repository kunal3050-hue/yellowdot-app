/**
 * HqEnquiry.jsx — Franchise head office · one enquiry
 * Its step, what to do next, notes, and (once the agreement is done) the jobs
 * to finish before the centre opens.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PageShell, PageHeader, Button, Badge, Input, Modal, Select, useToast } from "../../components/ui";
import { enquiries as api } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { schoolToday } from "../../utils/schoolDate";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, fmtDate } from "../reportCenter/reportUtils";
import { addDays } from "../lessonPlans/lessonMeta";
import EnquiryForm from "./EnquiryForm";
import OpeningJobs from "./OpeningJobs";
import { STAGE, STAGES, SOURCES, REASONS, contactText, labelOf } from "./enquiryUtils";

const box = { ...card, padding: 16 };
const h2 = { fontSize: 15, margin: "0 0 10px" };

export default function HqEnquiry() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [enquiry, setEnquiry] = useState(null);
  const [schools, setSchools] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState("");      // "" | edit | opening | live | close
  const { show } = useToast();

  const load = useCallback(async () => {
    setError("");
    try { const d = await api.get(id); setEnquiry(d.enquiry); setSchools(d.schools); }
    catch (e) { setError(await reportError(e, "Could not load the enquiry.")); }
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  // One at a time, so an older answer can never replace a newer one on screen.
  const queue = useRef(Promise.resolve());
  /** Run a change that answers with the enquiry. True when it worked. */
  async function run(call, done) {
    setBusy(true);
    const mine = queue.current.then(call);
    queue.current = mine.catch(() => {});
    try { setEnquiry(await mine); setDialog(""); if (done) show(done, "success"); return true; }
    catch (e) { show(await reportError(e, "Could not save that."), "error"); return false; }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm(`Delete ${enquiry.name} and every note for good? This cannot be undone.`)) return;
    setBusy(true);
    try { await api.remove(id); show("Enquiry deleted.", "success"); navigate("/franchise-hq/enquiries"); }
    catch (e) { show(await reportError(e, "Could not delete it."), "error"); setBusy(false); }
  }

  const all = <Button size="sm" onClick={() => navigate("/franchise-hq/enquiries")}>All enquiries</Button>;
  if (!enquiry) {
    return <PageShell header={<PageHeader title="Enquiry" actions={all} />}><ErrorLine error={error} onRetry={load} />{!error && <p style={muted}>Loading…</p>}</PageShell>;
  }
  const e = enquiry;
  return (
    <PageShell header={<PageHeader title={e.name} subtitle={[e.city, contactText(e)].filter(Boolean).join(" · ")}
      actions={<div style={{ display: "flex", gap: 8 }}>{all}<Button size="sm" onClick={() => setDialog("edit")}>Edit details</Button></div>} />}>
      <div style={{ display: "grid", gap: 16, maxWidth: 1080 }}>
        <Step e={e} schools={schools} busy={busy} run={run} open={setDialog} remove={remove} />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16, alignItems: "start" }}>
          <div style={{ display: "grid", gap: 16 }}>
            {!e.closed && e.stage !== "live" && <Next key={`${e.nextDate}|${e.nextNote}`} e={e} busy={busy} run={run} />}
            <section style={box}>
              <h2 style={h2}>About them</h2>
              <p style={{ margin: 0, fontSize: 14, whiteSpace: "pre-line" }}>{e.details || <span style={muted}>Nothing written yet.</span>}</p>
              <p style={{ ...muted, margin: "10px 0 0" }}>Got in touch {fmtDate(e.receivedOn)} · {labelOf(SOURCES, e.source)}</p>
            </section>
          </div>
          <Notes e={e} busy={busy} run={run} />
        </div>
        {e.opening && <OpeningJobs e={e} busy={busy} run={run} changeDate={() => setDialog("opening")} />}
      </div>

      {dialog === "edit" && <EnquiryForm enquiry={e} onClose={() => setDialog("")} onSaved={x => { setEnquiry(x); setDialog(""); show("Saved.", "success"); }} />}
      {dialog === "opening" && <OpeningDialog e={e} busy={busy} onClose={() => setDialog("")} onSave={date => run(() => api.setOpening(id, date), e.stage === "opening" ? "Opening day changed." : "Opening started.")} />}
      {dialog === "live" && <LiveDialog e={e} schools={schools} busy={busy} onClose={() => setDialog("")} onSave={schoolId => run(() => api.goLive(id, schoolId), "The centre is live.")} />}
      {dialog === "close" && <CloseDialog busy={busy} onClose={() => setDialog("")} onSave={(reason, note) => run(() => api.close(id, reason, note), "Enquiry closed.")} />}
    </PageShell>
  );
}

function Step({ e, schools, busy, run, open, remove }) {
  const at = STAGES.findIndex(s => s.id === e.stage);
  const move = stage => run(() => api.setStage(e.enquiryId, stage), `Moved to ${STAGE[stage].label}.`);
  const btn = (label, onClick, variant = "ghost") => <Button size="sm" variant={variant} disabled={busy} onClick={onClick}>{label}</Button>;
  const next = { enquiry: "meeting", meeting: "agreement" }[e.stage];
  const back = { meeting: "enquiry", agreement: "meeting", opening: "agreement" }[e.stage];
  const canGoBack = back && !(e.stage === "opening" && e.opening.done > 0);
  function goBack() {
    if (e.stage === "opening" && !window.confirm("Go back to Agreement? The opening jobs for this centre will be removed.")) return;
    move(back);
  }
  return (
    <section style={box} aria-label="Step">
      <ol style={{ display: "flex", flexWrap: "wrap", gap: 8, listStyle: "none", margin: "0 0 14px", padding: 0 }}>
        {STAGES.map((s, i) => (
          <li key={s.id} aria-current={i === at ? "step" : undefined} style={{
            flex: "1 1 110px", padding: "8px 10px", borderRadius: 8, fontSize: 13, textAlign: "center", fontWeight: i === at ? 700 : 500,
            background: i === at && !e.closed ? "var(--yd-yellow-light, #FFF9E0)" : "transparent", border: `1px solid ${i === at && !e.closed ? "var(--yd-yellow)" : "var(--yd-border)"}`, color: i <= at ? "var(--yd-charcoal)" : "var(--yd-text-muted)",
          }}>{i < at ? "✓ " : ""}{s.label}</li>
        ))}
      </ol>
      {e.closed ? (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Badge variant="neutral">Closed</Badge>
          <span style={{ flex: 1, fontSize: 14 }}>{labelOf(REASONS, e.closed.reason)}{e.closed.note && `: ${e.closed.note}`}</span>
          {btn("Delete for good", remove)}{btn("Reopen", () => run(() => api.reopen(e.enquiryId), "Reopened."), "primary")}
        </div>
      ) : e.stage === "live" ? (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ flex: 1, fontSize: 14 }}>
            Open as <strong>{schools.find(s => s.schoolId === e.schoolId)?.name || e.schoolId}</strong>. <Link to="/franchise-hq/franchises" style={{ textDecoration: "underline" }}>Add its agreement and royalty terms</Link> if you have not yet.
          </span>
          {btn("Undo live", () => window.confirm("Move this back to Opening? The school itself does not change.") && run(() => api.goLive(e.enquiryId, ""), "Moved back to Opening."))}
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {btn("Close enquiry", () => open("close"))}
          {canGoBack && btn(`Back to ${STAGE[back].label}`, goBack)}
          {next && btn(`Move to ${STAGE[next].label}`, () => move(next), "primary")}
          {e.stage === "agreement" && btn("Start the opening", () => open("opening"), "primary")}
          {e.stage === "opening" && btn("Mark centre live", () => open("live"), "primary")}
        </div>
      )}
    </section>
  );
}

function Next({ e, busy, run }) {
  const [date, setDate] = useState(e.nextDate || addDays(schoolToday(), 1));
  const [note, setNote] = useState(e.nextNote);
  const changed = note.trim() !== e.nextNote || date !== e.nextDate;
  return (
    <section style={box}>
      <h2 style={h2}>What to do next {e.due && <Badge variant="danger">{e.nextDate === schoolToday() ? "Due today" : `Due since ${fmtDate(e.nextDate)}`}</Badge>}</h2>
      <form style={{ display: "grid", gap: 10 }} onSubmit={ev => { ev.preventDefault(); run(() => api.setNext(e.enquiryId, date, note), "Saved. It shows on the overview when it is due."); }}>
        <Input label="To do" value={note} maxLength={200} placeholder="e.g. Call about the site visit" onChange={x => setNote(x.target.value)} />
        <Input label="On" type="date" min={schoolToday()} value={date} onChange={x => setDate(x.target.value)} />
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          {e.nextDate && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => api.setNext(e.enquiryId, "", ""), "Done. Set the next thing when you know it.")}>Done</Button>}
          <Button size="sm" variant="primary" type="submit" disabled={busy || !note.trim() || !date || !changed}>Save</Button>
        </div>
      </form>
    </section>
  );
}

const when = iso => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

function Notes({ e, busy, run }) {
  const [text, setText] = useState("");
  return (
    <section style={box}>
      <h2 style={h2}>Notes and history</h2>
      <form style={{ display: "grid", gap: 8, marginBottom: 12 }} onSubmit={async ev => { ev.preventDefault(); if (await run(() => api.addNote(e.enquiryId, text))) setText(""); }}>
        <textarea className="yd-input" rows={2} maxLength={500} aria-label="New note" placeholder="What was said or agreed" value={text} onChange={x => setText(x.target.value)} style={{ height: "auto" }} />
        <div style={{ textAlign: "right" }}><Button size="sm" type="submit" disabled={busy || !text.trim()}>Add note</Button></div>
      </form>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10, maxHeight: 420, overflowY: "auto" }}>
        {e.history.map((h, i) => (
          <li key={`${h.at}-${i}`} style={{ fontSize: 14, paddingLeft: 10, borderLeft: `3px solid ${h.kind === "note" ? "var(--yd-yellow)" : "var(--yd-border)"}` }}>
            <div style={{ whiteSpace: "pre-line" }}>{h.text}</div>
            <div style={{ ...muted, fontSize: 12 }}>{[when(h.at), h.by].filter(Boolean).join(" · ")}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Dialogs ─────────────────────────────────────────────────────────────────

function Dialog({ title, action, disabled, busy, onClose, onSave, children }) {
  return (
    <Modal isOpen onClose={() => !busy && onClose()} title={title}
      footer={<div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} disabled={disabled} onClick={onSave}>{action}</Button></div>}>
      <div style={{ display: "grid", gap: 14 }}>{children}</div>
    </Modal>
  );
}

function OpeningDialog({ e, busy, onClose, onSave }) {
  const moving = e.stage === "opening";
  const [date, setDate] = useState(e.opening?.date || addDays(schoolToday(), 120));
  return (
    <Dialog title={moving ? "Change the opening day" : "Start the opening"} action={moving ? "Change" : "Start"} disabled={!date} busy={busy} onClose={onClose} onSave={() => onSave(date)}>
      <Input label="Planned opening day" type="date" min={schoolToday()} value={date} onChange={x => setDate(x.target.value)} />
      <p style={{ ...muted, margin: 0 }}>{moving
        ? "Jobs not done yet move with it. Dates you set yourself stay as they are."
        : "This makes a list of jobs from your opening checklist, each with its own date. Jobs that should already be done are due today."}</p>
    </Dialog>
  );
}

function LiveDialog({ e, schools, busy, onClose, onSave }) {
  const [schoolId, setSchoolId] = useState("");
  const left = e.opening.total - e.opening.done;
  if (!schools.length) {
    return (
      <Modal isOpen onClose={onClose} title="Mark centre live" footer={<Button onClick={onClose}>OK</Button>}>
        <p style={{ margin: 0 }}>No linked school is free to choose. Ask KUE BOXS Care to create this centre’s school and link it to your head office, then come back here.</p>
      </Modal>
    );
  }
  return (
    <Dialog title="Mark centre live" action="Mark live" disabled={!schoolId} busy={busy} onClose={onClose} onSave={() => onSave(schoolId)}>
      <Select label="Which school is it?" value={schoolId} onChange={x => setSchoolId(x.target.value)} options={[{ value: "", label: "Pick a school" }, ...schools.map(s => ({ value: s.schoolId, label: s.name }))]} />
      {left > 0 && <p style={{ margin: 0, fontSize: 14 }}>{left} {left === 1 ? "job is" : "jobs are"} not done yet. You can still tick them off after it is live.</p>}
      <p style={{ ...muted, margin: 0 }}>Not in the list? Ask KUE BOXS Care to create the school and link it to your head office.</p>
    </Dialog>
  );
}

function CloseDialog({ busy, onClose, onSave }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  return (
    <Dialog title="Close enquiry" action="Close enquiry" disabled={!reason} busy={busy} onClose={onClose} onSave={() => onSave(reason, note)}>
      <Select label="Why it did not go ahead" value={reason} onChange={x => setReason(x.target.value)} options={[{ value: "", label: "Pick a reason" }, ...REASONS]} />
      <Input label="Note (optional)" value={note} maxLength={300} onChange={x => setNote(x.target.value)} />
      <p style={{ ...muted, margin: 0 }}>It moves to Closed with its notes. You can reopen it later.</p>
    </Dialog>
  );
}
