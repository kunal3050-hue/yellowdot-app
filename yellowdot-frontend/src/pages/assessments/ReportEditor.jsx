/**
 * ReportEditor.jsx — one child's progress report for a term
 * ─────────────────────────────────────────────────────────────────────
 * Rate every skill of the child's age group, area by area; a remark per area;
 * up to six highlights picked from the term's Child Journey observations; and
 * the remark for the term. Read-only once it is not the caller's to edit.
 * Used by the desktop page and the phone screen (`compact`).
 *
 * Owns the draft only; the parent passes the actions:
 *   onSave(draft) → report     onSubmit() / onPublish() / onWithdraw() / onSendBack(note)
 *   onPdf()                    onBack()
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, FileDown, Send, Undo2, Eye, EyeOff, MessageSquareWarning } from "lucide-react";
import { Button, Badge, Modal } from "../../components/ui";
import { AREAS, AGE, RATINGS, STATUS, DOMAIN_LABEL, fmtDate, fmtWhen, ratingCounts } from "./assessmentMeta";

const draftOf = r => ({
  ratings: { ...r.ratings },
  areaRemarks: { ...r.areaRemarks },
  overallRemark: r.overallRemark || "",
  highlights: (r.highlights || []).map(h => h.id),
});

export default function ReportEditor({
  report, observations = [], term, canManage, maxHighlights = 6, busy = "", compact = false,
  onBack, onSave, onSubmit, onPublish, onWithdraw, onSendBack, onPdf,
}) {
  const [draft, setDraft] = useState(() => draftOf(report));
  const [dirty, setDirty] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const [note, setNote] = useState("");
  const top = useRef(null);
  // Opened from a long list: start at the child's name, not wherever the list was scrolled.
  useEffect(() => { top.current?.scrollIntoView({ block: "start" }); }, []);

  const editable = report.status === "draft" || report.status === "returned" || (report.status === "submitted" && canManage);
  const set = patch => { setDraft(d => ({ ...d, ...patch })); setDirty(true); };
  const rate = (skillId, rating) => set({ ratings: { ...draft.ratings, [skillId]: draft.ratings[skillId] === rating ? undefined : rating } });
  const toggleHighlight = id => set({
    highlights: draft.highlights.includes(id) ? draft.highlights.filter(x => x !== id) : [...draft.highlights, id].slice(0, maxHighlights),
  });

  const rated = report.skills.filter(s => draft.ratings[s.id]).length;
  const total = report.skills.length;
  const complete = rated === total && draft.overallRemark.trim().length >= 10;
  const counts = ratingCounts({ ...report, ratings: draft.ratings });
  const byArea = useMemo(() => AREAS.map(a => ({ area: a, skills: report.skills.filter(s => s.area === a.id) })).filter(x => x.skills.length), [report.skills]);
  const status = STATUS[report.status] || STATUS.draft;

  const save = async () => { const r = await onSave(draft); if (r) setDirty(false); return r; };
  // Saving first, so what is submitted or published is what is on screen.
  const saveThen = fn => async () => { if (dirty && !(await save())) return; fn(); };
  const rateAllRemaining = rating => set({ ratings: { ...Object.fromEntries(report.skills.map(s => [s.id, rating])), ...Object.fromEntries(Object.entries(draft.ratings).filter(([, v]) => v)) } });

  return (
    <div ref={top} style={{ display: "flex", flexDirection: "column", gap: compact ? 12 : 16, paddingBottom: 8, scrollMarginTop: 80 }}>
      {/* Who and where it stands */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {onBack && <Button size="sm" variant="ghost" leftIcon={<ArrowLeft size={14} />} onClick={() => { if (dirty && !window.confirm("Leave without saving?")) return; onBack(); }}>Back</Button>}
        <div style={{ flex: 1, minWidth: 180 }}>
          <div style={{ fontSize: compact ? 17 : 20, fontWeight: 800, color: "var(--yd-charcoal)" }}>{report.studentName}</div>
          <div style={muted}>{[report.className, AGE[report.ageGroup]?.label, term ? `${term.label} · ${term.academicYear}` : report.termLabel].filter(Boolean).join(" · ")}</div>
        </div>
        <Badge variant={status.badge} dot>{status.label}</Badge>
      </div>

      {report.status === "returned" && report.returnNote && (
        <div style={{ ...banner, background: "var(--yd-danger-soft)", borderColor: "var(--yd-danger-border)", color: "var(--yd-danger)" }}>
          <MessageSquareWarning size={16} style={{ flex: "0 0 auto", marginTop: 1 }} />
          <div><strong>{report.returnedByName || "The principal"} sent this back:</strong> {report.returnNote}</div>
        </div>
      )}
      {report.status === "submitted" && (
        <div style={banner}>{canManage
          ? `Submitted by ${report.submittedByName || "the teacher"} ${fmtWhen(report.submittedAt)}. Read it through, then publish it to parents or send it back.`
          : `With the principal for review since ${fmtWhen(report.submittedAt)}. You can edit it again if it is sent back.`}</div>
      )}
      {report.status === "published" && (
        <div style={{ ...banner, background: "var(--yd-success-soft)", borderColor: "var(--yd-success)" }}>
          Parents can read this report · published by {report.publishedByName || "staff"} {fmtWhen(report.publishedAt)}
        </div>
      )}

      {/* Progress and key */}
      <div style={{ ...panel, display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 13 }}>{rated} of {total} skills rated</strong>
          <div style={{ flex: 1, minWidth: 120, height: 8, borderRadius: 4, background: "var(--yd-bg-sunken)", overflow: "hidden", display: "flex" }}>
            {RATINGS.map(r => counts[r.id] ? <span key={r.id} title={`${r.label}: ${counts[r.id]}`} style={{ width: `${(counts[r.id] / total) * 100}%`, background: r.color }} /> : null)}
          </div>
          {editable && rated < total && rated > 0 && (
            <button style={linkBtn} onClick={() => rateAllRemaining("not_observed")}>Mark the rest “Not observed yet”</button>
          )}
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {RATINGS.map(r => (
            <span key={r.id} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12, color: "var(--yd-text-soft)" }}>
              <span style={{ ...chip(r, true), width: 22, height: 22, minWidth: 22, padding: 0 }}>{r.short}</span>{r.label}
            </span>
          ))}
        </div>
      </div>

      {/* Areas */}
      {byArea.map(({ area, skills }) => (
        <section key={area.id} style={{ ...panel, borderLeft: `4px solid ${area.color}`, padding: compact ? 10 : 14 }} aria-label={area.label}>
          <h3 style={{ margin: "0 0 8px", fontSize: 15, display: "flex", alignItems: "center", gap: 8 }}>
            <span aria-hidden="true">{area.emoji}</span>{area.label}
            <span style={{ ...muted, fontWeight: 500 }}>{skills.filter(s => draft.ratings[s.id]).length}/{skills.length}</span>
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {skills.map(s => {
              const cur = draft.ratings[s.id];
              return (
                <div key={s.id} style={{ display: "flex", alignItems: compact ? "stretch" : "center", gap: 10, flexDirection: compact ? "column" : "row", padding: "6px 0", borderTop: "1px solid var(--yd-border)" }}>
                  <span style={{ flex: 1, fontSize: 13.5, color: "var(--yd-charcoal)" }}>{s.label}</span>
                  <div role="radiogroup" aria-label={s.label} style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    {RATINGS.map(r => (
                      <button key={r.id} type="button" role="radio" aria-checked={cur === r.id} aria-label={r.label} title={r.label}
                        disabled={!editable} onClick={() => rate(s.id, r.id)}
                        style={{ ...chip(r, cur === r.id), flex: compact ? 1 : "0 0 auto", cursor: editable ? "pointer" : "default", opacity: !editable && cur !== r.id ? 0.45 : 1 }}>
                        {compact || cur !== r.id ? r.short : r.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {editable ? (
            <textarea className="yd-input" rows={2} maxLength={600} value={draft.areaRemarks[area.id] || ""} style={{ ...textarea, marginTop: 8 }}
              placeholder={`A line for parents about ${area.label.toLowerCase()} (optional)`}
              aria-label={`Remark: ${area.label}`}
              onChange={e => set({ areaRemarks: { ...draft.areaRemarks, [area.id]: e.target.value } })} />
          ) : draft.areaRemarks[area.id] ? (
            <p style={{ margin: "8px 0 0", fontSize: 13, fontStyle: "italic", color: "var(--yd-text-soft)", whiteSpace: "pre-line" }}>{draft.areaRemarks[area.id]}</p>
          ) : null}
        </section>
      ))}

      {/* Highlights from Child Journey */}
      <section style={panel} aria-label="Moments from the term">
        <h3 style={{ margin: "0 0 4px", fontSize: 15 }}>⭐ Moments from the term</h3>
        <p style={{ ...muted, margin: "0 0 8px" }}>
          Pick up to {maxHighlights} observations from Child Journey to show on the report. {draft.highlights.length} picked.
        </p>
        {observations.length === 0 && !(report.highlights || []).length ? (
          <p style={{ ...muted, margin: 0 }}>No observations of {report.studentName.split(" ")[0]} were recorded in Child Journey this term.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {(editable ? observations : (report.highlights || [])).map(o => {
              const on = draft.highlights.includes(o.id);
              const full = !on && draft.highlights.length >= maxHighlights;
              return (
                <label key={o.id} style={{ ...obsRow, borderColor: on ? "var(--yd-yellow-500, #F5C518)" : "var(--yd-border)", background: on ? "var(--yd-yellow-50, #FFFBEB)" : "var(--yd-surface)", cursor: editable && !full ? "pointer" : "default" }}>
                  {editable && <input type="checkbox" checked={on} disabled={full} onChange={() => toggleHighlight(o.id)} style={{ marginTop: 3 }} />}
                  <span style={{ flex: 1 }}>
                    <span style={{ ...muted, display: "block" }}>
                      {fmtDate(o.date)}{o.domain ? ` · ${DOMAIN_LABEL[o.domain] || o.domain}` : ""}{o.level ? ` · ${"★".repeat(o.level)}` : ""}
                      {o.visibility === "staff_only" ? " · staff-only in Child Journey" : ""}
                    </span>
                    <span style={{ fontSize: 13.5, color: "var(--yd-charcoal)" }}>{o.text || "(no text)"}</span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </section>

      {/* Remark for the term */}
      <section style={panel} aria-label="Teacher's remark">
        <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>Teacher's remark for the term</h3>
        {editable ? (
          <textarea className="yd-input" rows={compact ? 5 : 4} maxLength={1500} value={draft.overallRemark} style={textarea}
            aria-label="Teacher's remark for the term"
            placeholder="How the term went, what the child enjoyed, and what you will work on next. Parents read this first."
            onChange={e => set({ overallRemark: e.target.value })} />
        ) : <p style={{ margin: 0, fontSize: 14, whiteSpace: "pre-line" }}>{draft.overallRemark || "—"}</p>}
      </section>

      {/* Actions */}
      <div style={{ ...stickyBar, ...(compact ? { flexWrap: "nowrap", padding: "8px 10px", gap: 6 } : null) }}>
        {!compact && <span style={muted}>{dirty ? "Unsaved changes" : report.saved ? `Saved${report.updatedByName ? ` by ${report.updatedByName}` : ""} ${fmtWhen(report.updatedAt)}` : "Not saved yet"}</span>}
        <div style={{ flex: 1 }} />
        {report.saved && <Button size="sm" variant="ghost" leftIcon={<FileDown size={14} />} loading={busy === "pdf"} disabled={dirty} onClick={onPdf}>{compact ? "PDF" : "Preview PDF"}</Button>}
        {editable && <Button size="sm" variant={dirty ? "primary" : "outline"} leftIcon={<Check size={14} />} loading={busy === "save"} disabled={!dirty} onClick={save}>Save</Button>}
        {(report.status === "draft" || report.status === "returned") && (
          <Button size="sm" variant="primary" leftIcon={<Send size={14} />} loading={busy === "submit"} disabled={!complete}
            title={complete ? "" : "Rate every skill and write the remark for the term first"} onClick={saveThen(onSubmit)}>
            {compact ? "Submit" : "Submit for review"}
          </Button>
        )}
        {canManage && report.status === "submitted" && <>
          <Button size="sm" variant="outline" leftIcon={<Undo2 size={14} />} onClick={() => setSendingBack(true)}>Send back</Button>
          <Button size="sm" variant="primary" leftIcon={<Eye size={14} />} loading={busy === "publish"} disabled={!complete} onClick={saveThen(onPublish)}>{compact ? "Publish" : "Publish to parents"}</Button>
        </>}
        {canManage && report.status === "published" && (
          <Button size="sm" variant="outline" leftIcon={<EyeOff size={14} />} loading={busy === "withdraw"}
            onClick={() => { if (window.confirm("Take this report back from parents? They will no longer see it until it is published again.")) onWithdraw(); }}>
            Withdraw
          </Button>
        )}
      </div>

      <Modal isOpen={sendingBack} onClose={() => setSendingBack(false)} title="Send back to the teacher"
        footer={<div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" onClick={() => setSendingBack(false)}>Cancel</Button>
          <Button variant="primary" loading={busy === "return"} disabled={!note.trim()}
            onClick={async () => { if (await onSendBack(note.trim())) { setSendingBack(false); setNote(""); } }}>Send back</Button>
        </div>}>
        <p style={{ marginTop: 0, fontSize: 13 }}>Say what should change. The teacher sees this on the report.</p>
        <textarea className="yd-input" rows={4} maxLength={800} autoFocus value={note} style={textarea} aria-label="What should change"
          placeholder="e.g. Please add a line on numeracy and how parents can help at home." onChange={e => setNote(e.target.value)} />
      </Modal>
    </div>
  );
}

const chip = (r, on) => ({
  minWidth: 34, height: 32, padding: "0 10px", borderRadius: 8, fontSize: 12.5, fontWeight: 700,
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  border: `1.5px solid ${on ? r.color : "var(--yd-border)"}`,
  background: on ? r.soft : "var(--yd-surface)", color: on ? r.color : "var(--yd-text-soft)",
});
const muted     = { color: "var(--yd-text-muted)", fontSize: 12 };
const panel     = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 14, background: "var(--yd-surface)" };
const banner    = { display: "flex", gap: 8, alignItems: "flex-start", padding: "10px 14px", borderRadius: 10, fontSize: 13, border: "1px solid var(--yd-border)", background: "var(--yd-bg-sunken)", color: "var(--yd-charcoal)" };
const textarea  = { width: "100%", resize: "vertical", fontFamily: "inherit", lineHeight: 1.5, boxSizing: "border-box" };
const linkBtn   = { background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--yd-text-soft)", fontSize: 12, textDecoration: "underline" };
const obsRow    = { display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 10px", borderRadius: 10, border: "1.5px solid" };
const stickyBar = { position: "sticky", bottom: 0, zIndex: 2, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "12px 14px",
  background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 12, boxShadow: "var(--yd-shadow-md, 0 4px 16px rgba(0,0,0,.08))" };
