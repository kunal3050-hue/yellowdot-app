/**
 * ApplicantBoard.jsx — applicants as cards in one column per stage. Drag a
 * card to another open stage; dropping on Hired or Not selected opens the
 * same step as the drawer's buttons (the page decides). Those two columns
 * show the last 30 days only.
 */
import { useState } from "react";
import { STAGE_STYLE, daysSince, fmtDate, fmtTime, labelOf } from "./hiringMeta";

const CLOSED_DAYS = 30;
const isClosed = stage => stage === "hired" || stage === "rejected";

export default function ApplicantBoard({ applicants, meta, onOpen, onDrop }) {
  const [dragId, setDragId] = useState("");
  const [over, setOver] = useState("");
  const mayDrop = stage => (isClosed(stage) ? meta.can.approve : meta.can.edit);
  const inStage = stage => applicants.filter(a => a.stage === stage && (!isClosed(stage) || daysSince(a.stageChangedAt) <= CLOSED_DAYS));

  const drop = stage => {
    const a = applicants.find(x => x.id === dragId);
    setDragId(""); setOver("");
    if (a && a.stage !== stage && mayDrop(stage)) onDrop(a, stage);
  };
  const detail = a => {
    const next = a.interviews.find(i => i.result === "pending");
    if (a.stage === "interview" && next) return `Interview ${fmtDate(next.date)}, ${fmtTime(next.time)}`;
    if (a.stage === "rejected") return labelOf(meta.rejectReasons, a.rejectReason);
    const days = daysSince(a.stageChangedAt);
    return days === 0 ? "Today" : `${days}d in stage`;
  };

  return (
    <div style={{ display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(145px, 1fr)", gap: 10, overflowX: "auto", paddingBottom: 8 }}>
      {meta.stages.map(({ id: stage, label }) => {
        const list = inStage(stage);
        return (
          <section key={stage} aria-label={label}
            onDragOver={ev => { if (dragId && mayDrop(stage)) { ev.preventDefault(); setOver(stage); } }}
            onDragLeave={() => setOver(o => (o === stage ? "" : o))}
            onDrop={ev => { ev.preventDefault(); drop(stage); }}
            style={{
              background: over === stage ? "var(--yd-yellow-pale)" : "var(--yd-bg-sunken)",
              border: `1px ${over === stage ? "dashed var(--yd-yellow-dark)" : "solid var(--yd-border)"}`,
              borderRadius: 12, padding: 8, minHeight: 320, display: "flex", flexDirection: "column", gap: 8,
            }}>
            <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "2px 4px 4px", borderBottom: `3px solid ${STAGE_STYLE[stage].edge}` }}>
              <span style={{ fontWeight: 700, fontSize: 13, color: "var(--yd-charcoal)" }}>{label}</span>
              <span style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>{list.length}</span>
            </header>
            {isClosed(stage) && <div style={{ fontSize: 11, color: "var(--yd-text-muted)", padding: "0 4px" }}>Last {CLOSED_DAYS} days</div>}
            {list.map(a => {
              const drag = meta.can.edit && !isClosed(stage);
              return (
                <button key={a.id} type="button" draggable={drag} onClick={() => onOpen(a.id)}
                  onDragStart={ev => { setDragId(a.id); ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", a.id); }}
                  onDragEnd={() => { setDragId(""); setOver(""); }}
                  style={{
                    textAlign: "left", cursor: drag ? "grab" : "pointer", background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 10,
                    padding: "9px 10px", boxShadow: "var(--yd-shadow-xs)", opacity: dragId === a.id ? 0.5 : 1, font: "inherit", color: "inherit",
                  }}>
                  <div style={{ fontWeight: 600, fontSize: 13, color: "var(--yd-charcoal)" }}>{a.name}</div>
                  <div style={{ fontSize: 12, color: "var(--yd-text-soft)" }}>{a.openingTitle}</div>
                  <div style={{ fontSize: 12, color: "var(--yd-text-soft)" }}>
                    {[a.qualification, a.experienceYears !== null && `${a.experienceYears} yr`].filter(Boolean).join(" · ")}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--yd-text-muted)", marginTop: 6 }}>{detail(a)}{a.cv ? " · CV" : ""}</div>
                </button>
              );
            })}
            {!list.length && <div style={{ fontSize: 12, color: "var(--yd-text-muted)", textAlign: "center", padding: "18px 4px" }}>None</div>}
          </section>
        );
      })}
    </div>
  );
}
