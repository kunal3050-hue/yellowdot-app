/**
 * ApplicantDrawer.jsx — one applicant: details, CV, interviews, history.
 * The page owns moving stages, hiring and the edit form (the board uses
 * them too); this owns notes, interviews and the CV.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarPlus, Download, Mail, Pencil, Phone, RotateCcw, Trash2, Upload, UserCheck, XCircle } from "lucide-react";
import { Badge, Button, Drawer, Input, Select, useToast } from "../../components/ui";
import hiringService, { hiringError } from "../../services/hiringService";
import { RESULT_BADGE, STAGE_STYLE, area, errorBox, fmtDate, fmtTime, grid2, labelOf, muted, saveBlob } from "./hiringMeta";

export default function ApplicantDrawer({ id, tick, meta, onClose, onOpen, onChanged, onMove, onEdit, onHire }) {
  const { show: toast } = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [slot, setSlot] = useState(null);              // interview being set or changed
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    setError("");
    try { setData(await hiringService.applicant(id)); }
    catch (e) { setError(hiringError(e, "Could not load this applicant.")); }
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load, tick]);

  const run = async (key, fn, okText) => {
    setBusy(key);
    try { await fn(); if (okText) toast(okText, "success"); await load(); onChanged(); return true; }
    catch (e) { toast(hiringError(e), "error"); return false; }
    finally { setBusy(""); }
  };
  const a = data?.applicant;
  const can = meta.can;
  const open = a && meta.openStages.includes(a.stage);

  const downloadCv = async () => {
    try { saveBlob(await hiringService.cvBlob(a.id), `CV ${a.name}.${a.cv.ext || "pdf"}`); }
    catch (e) { toast(hiringError(e, "Could not open the CV."), "error"); }
  };
  const addCv = e => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) { toast("The CV is too large. The limit is 3 MB.", "error"); return; }
    run("cv", () => hiringService.uploadCv(a.id, file), "CV added.");
  };
  const addNote = async type => { if (await run("note", () => hiringService.log(a.id, { type, text: note }))) setNote(""); };
  const remove = async () => {
    if (!window.confirm(`Delete ${a.name} for good? Their details, CV and history are erased and cannot be brought back.`)) return;
    try { await hiringService.removeApplicant(a.id); toast("Applicant deleted.", "success"); onClose(); onChanged(); }
    catch (e) { toast(hiringError(e), "error"); }
  };

  return (
    <Drawer isOpen onClose={onClose} width={540} title={a ? a.name : "Applicant"}>
      {error && <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>}
      {!a ? !error && <p style={muted}>Loading…</p> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Badge variant={STAGE_STYLE[a.stage].badge}>{labelOf(meta.stages, a.stage)}</Badge>
              <span style={{ fontSize: 13, color: "var(--yd-charcoal)", fontWeight: 600 }}>{a.openingTitle}</span>
            </div>
            {a.stage === "rejected" && <p style={{ ...muted, margin: "6px 0 0" }}>{labelOf(meta.rejectReasons, a.rejectReason)}{a.rejectNote ? `: ${a.rejectNote}` : ""}</p>}
            {a.stage === "hired" && a.staffId && <p style={{ margin: "6px 0 0", fontSize: 13 }}><Link to={`/staff/employees/${a.staffId}`}>Open their employee record</Link></p>}
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 8, fontSize: 13 }}>
              <a href={`tel:${a.phone}`} style={link}><Phone size={13} /> {a.phone}</a>
              {a.email && <a href={`mailto:${a.email}`} style={link}><Mail size={13} /> {a.email}</a>}
            </div>
          </div>

          {data.others.length > 0 && (
            <div style={{ ...muted, background: "var(--yd-yellow-pale)", borderRadius: 10, padding: "10px 12px" }}>
              Same phone number on:{" "}
              {data.others.map((o, i) => (
                <span key={o.id}>{i > 0 && ", "}<button type="button" style={linkButton} onClick={() => onOpen(o.id)}>{o.name}, {o.openingTitle}</button> ({labelOf(meta.stages, o.stage)})</span>
              ))}
            </div>
          )}

          <dl style={facts}>
            <Fact k="Qualification" v={a.qualification} />
            <Fact k="Experience" v={a.experienceYears === null ? "" : `${a.experienceYears} ${a.experienceYears === 1 ? "year" : "years"}`} />
            <Fact k="City or area" v={a.city} />
            <Fact k="Expected pay" v={a.expectedPay} />
            <Fact k="Can start from" v={fmtDate(a.availableFrom)} />
            <Fact k="Came from" v={labelOf(meta.sources, a.source) + (a.referredBy ? ` (${a.referredBy})` : "")} />
            <Fact k="Applied" v={fmtDate(a.createdAt)} />
          </dl>
          {a.message && <p style={{ margin: 0, fontSize: 13, whiteSpace: "pre-wrap", color: "var(--yd-charcoal)" }}>{a.message}</p>}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {a.cv && <Button size="sm" variant="outline" leftIcon={<Download size={13} />} onClick={downloadCv}>Download CV</Button>}
            {can.edit && <Button size="sm" variant="ghost" leftIcon={<Upload size={13} />} loading={busy === "cv"} onClick={() => fileRef.current?.click()}>{a.cv ? "Replace CV" : "Add CV"}</Button>}
            {can.edit && a.stage !== "hired" && <Button size="sm" variant="ghost" leftIcon={<Pencil size={13} />} onClick={() => onEdit(a)}>Edit details</Button>}
            <input ref={fileRef} type="file" hidden accept=".pdf,.doc,.docx,image/jpeg,image/png" onChange={addCv} />
          </div>

          {open && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
              {can.edit && (
                <div style={{ width: 180 }}>
                  <Select label="Stage" id="ap-stage" value={a.stage} options={meta.stages.filter(s => meta.openStages.includes(s.id)).map(s => ({ value: s.id, label: s.label }))}
                    onChange={e => onMove(a, e.target.value)} />
                </div>
              )}
              {can.approve && <Button size="sm" variant="primary" leftIcon={<UserCheck size={13} />} onClick={() => onHire(a)}>Hire</Button>}
              {can.approve && <Button size="sm" variant="outline" leftIcon={<XCircle size={13} />} onClick={() => onMove(a, "rejected")}>Not selected</Button>}
            </div>
          )}
          {a.stage === "rejected" && can.edit && (
            <div><Button size="sm" variant="outline" leftIcon={<RotateCcw size={13} />} onClick={() => onMove(a, "shortlisted")}>Reopen</Button></div>
          )}

          <section>
            <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
              <h3 style={head}>Interviews</h3>
              {open && can.edit && !slot && <Button size="xs" variant="ghost" leftIcon={<CalendarPlus size={13} />} style={{ marginLeft: "auto" }} onClick={() => setSlot({})}>Set an interview</Button>}
            </div>
            {!a.interviews.length && !slot && <p style={{ ...muted, margin: 0 }}>None yet.</p>}
            <div style={{ display: "grid", gap: 8 }}>
              {a.interviews.map(i => slot?.id === i.id ? null : (
                <div key={i.id} style={box}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <strong style={{ fontSize: 13, color: "var(--yd-charcoal)" }}>{fmtDate(i.date)}, {fmtTime(i.time)}</strong>
                    <Badge variant={RESULT_BADGE[i.result]}>{labelOf(meta.interviewResults, i.result)}</Badge>
                    {open && can.edit && <Button size="xs" variant="ghost" style={{ marginLeft: "auto" }} onClick={() => setSlot(i)}>{i.result === "pending" ? "Record result" : "Change"}</Button>}
                  </div>
                  <div style={muted}>{[labelOf(meta.interviewModes, i.mode), i.place, i.interviewerName && `with ${i.interviewerName}`].filter(Boolean).join(" · ")}</div>
                  {i.feedback && <div style={{ fontSize: 13, whiteSpace: "pre-wrap", marginTop: 4, color: "var(--yd-charcoal)" }}>{i.feedback}</div>}
                </div>
              ))}
              {slot && (
                <InterviewForm key={slot.id || "new"} interview={slot.id ? slot : null} meta={meta} busy={busy === "slot"} onCancel={() => setSlot(null)}
                  onSave={async body => { if (await run("slot", () => hiringService.saveInterview(a.id, slot.id, body), "Interview saved.")) setSlot(null); }}
                  onRemove={async () => { if (window.confirm("Remove this interview?") && await run("slot", () => hiringService.removeInterview(a.id, slot.id))) setSlot(null); }} />
              )}
            </div>
          </section>

          <section>
            <h3 style={{ ...head, marginBottom: 8 }}>History</h3>
            {can.edit && (
              <div style={{ ...box, marginBottom: 12 }}>
                <textarea className="yd-input" rows={2} maxLength={2000} style={area} aria-label="Note" placeholder="Add a note, or what was said on a call" value={note} onChange={e => setNote(e.target.value)} />
                <div style={{ display: "flex", gap: 8, marginTop: 8, justifyContent: "flex-end" }}>
                  <Button size="sm" variant="ghost" disabled={!note.trim() || busy === "note"} onClick={() => addNote("call")}>Save as call</Button>
                  <Button size="sm" variant="primary" loading={busy === "note"} disabled={!note.trim()} onClick={() => addNote("note")}>Save note</Button>
                </div>
              </div>
            )}
            <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
              {data.activity.map(x => (
                <li key={x.id} style={{ borderLeft: "2px solid var(--yd-border)", paddingLeft: 10 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "var(--yd-charcoal)" }}>
                    {x.type === "stage" ? `${labelOf(meta.stages, x.fromStage)} → ${labelOf(meta.stages, x.toStage)}` : KIND[x.type] || "Note"}
                  </div>
                  {x.text && <div style={{ fontSize: 13, whiteSpace: "pre-wrap", color: "var(--yd-charcoal)" }}>{x.text}</div>}
                  <div style={{ ...muted, fontSize: 12 }}>{fmtDate(x.at)}{x.byName ? ` · ${x.byName}` : ""}</div>
                </li>
              ))}
            </ol>
          </section>

          {can.delete && <div><Button size="xs" variant="ghost" leftIcon={<Trash2 size={13} />} onClick={remove}>Delete applicant</Button></div>}
        </div>
      )}
    </Drawer>
  );
}

const KIND = { created: "Applied", note: "Note", call: "Call", interview: "Interview" };

function InterviewForm({ interview, meta, busy, onSave, onRemove, onCancel }) {
  const [f, setF] = useState(() => ({ date: "", time: "11:00", mode: "in_person", place: "", interviewerId: "", result: "pending", feedback: "", ...interview }));
  const set = key => e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); };
  return (
    <div style={{ ...box, borderColor: "var(--yd-yellow-dark)" }}>
      <div style={grid2}>
        <Input label="Date" id="iv-date" type="date" value={f.date} onChange={set("date")} />
        <Input label="Time" id="iv-time" type="time" value={f.time} onChange={set("time")} />
        <Select label="Kind" id="iv-mode" value={f.mode} options={meta.interviewModes.map(m => ({ value: m.id, label: m.label }))} onChange={set("mode")} />
        <Select label="Interviewer" id="iv-who" value={f.interviewerId} onChange={set("interviewerId")}
          options={[{ value: "", label: "Not set" }, ...meta.interviewers.map(u => ({ value: u.userId, label: u.name }))]} />
      </div>
      <div style={{ marginTop: 12 }}><Input label="Place or video link" id="iv-place" value={f.place} maxLength={160} onChange={set("place")} /></div>
      {interview && <>
        <div style={{ marginTop: 12 }}><Select label="How did it go?" id="iv-result" value={f.result} options={meta.interviewResults.map(r => ({ value: r.id, label: r.label }))} onChange={set("result")} /></div>
        <label className="yd-label" htmlFor="iv-fb" style={{ display: "block", margin: "12px 0 6px" }}>Feedback</label>
        <textarea id="iv-fb" className="yd-input" rows={3} maxLength={1500} style={area} value={f.feedback} onChange={set("feedback")} />
      </>}
      {!interview && <p style={{ ...muted, margin: "8px 0 0" }}>The interviewer gets an alert now and on the day. Tell the applicant yourself.</p>}
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        {interview && <Button size="sm" variant="ghost" onClick={onRemove}>Remove</Button>}
        <span style={{ flex: 1 }} />
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" variant="primary" loading={busy} disabled={!f.date || !f.time} onClick={() => onSave(f)}>Save</Button>
      </div>
    </div>
  );
}

function Fact({ k, v }) {
  return (
    <div>
      <dt style={{ fontSize: 11, color: "var(--yd-text-muted)", textTransform: "uppercase", letterSpacing: 0.3 }}>{k}</dt>
      <dd style={{ margin: 0, fontSize: 13, color: "var(--yd-charcoal)" }}>{v || "—"}</dd>
    </div>
  );
}

const link = { display: "inline-flex", alignItems: "center", gap: 5, color: "var(--yd-info)", textDecoration: "none" };
const linkButton = { font: "inherit", color: "var(--yd-info)", background: "none", border: 0, padding: 0, cursor: "pointer", textDecoration: "underline" };
const facts = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 16px", margin: 0, padding: 14, background: "var(--yd-bg-sunken)", borderRadius: 10 };
const box = { border: "1px solid var(--yd-border)", borderRadius: 10, padding: 12 };
const head = { fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--yd-text-muted)", margin: 0 };
