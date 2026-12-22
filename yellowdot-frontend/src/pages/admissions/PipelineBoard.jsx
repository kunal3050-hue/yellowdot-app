/**
 * PipelineBoard.jsx — enquiries as cards in one column per stage.
 * Drag a card to another open stage to move it. Dropping on Admitted or
 * Lost opens the same dialogs as the drawer's buttons (the parent decides).
 * Admitted and Lost show the last 30 days only, so the board stays about
 * the families still in play.
 */
import { useState } from "react";
import { Badge } from "../../components/ui";
import { STAGE_STYLE, labelOf, followUpText, daysSince } from "./admissionsMeta";

const CLOSED_DAYS = 30;

export default function PipelineBoard({ enquiries, meta, canMove, onOpen, onDrop }) {
  const [dragId, setDragId] = useState("");
  const [over, setOver] = useState("");
  const columns = [...meta.openStages, "admitted", "lost"];
  const byStage = Object.fromEntries(columns.map(s => [s, []]));
  enquiries.forEach(e => {
    if (!byStage[e.stage]) return;
    if ((e.stage === "admitted" || e.stage === "lost") && daysSince(e.stageChangedAt) > CLOSED_DAYS) return;
    byStage[e.stage].push(e);
  });
  // Most urgent first: overdue, then due today, then oldest follow-up date.
  const rank = e => (e.followUp === "overdue" ? 0 : e.followUp === "today" ? 1 : 2);
  Object.values(byStage).forEach(list => list.sort((a, b) => rank(a) - rank(b) || (a.nextFollowUpAt || "9").localeCompare(b.nextFollowUpAt || "9")));

  const drop = stage => {
    const e = enquiries.find(x => x.id === dragId);
    setDragId(""); setOver("");
    if (e && e.stage !== stage) onDrop(e, stage);
  };

  return (
    <div style={{ display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(220px, 1fr)", gap: 10, overflowX: "auto", paddingBottom: 8 }}>
      {columns.map(stage => {
        const closed = stage === "admitted" || stage === "lost";
        return (
          <section
            key={stage} aria-label={labelOf(meta.stages, stage)}
            onDragOver={ev => { if (canMove && dragId) { ev.preventDefault(); setOver(stage); } }}
            onDragLeave={() => setOver(o => (o === stage ? "" : o))}
            onDrop={ev => { ev.preventDefault(); drop(stage); }}
            style={{
              background: over === stage ? "var(--yd-yellow-pale)" : "var(--yd-bg-sunken)",
              border: `1px ${over === stage ? "dashed var(--yd-yellow-dark)" : "solid var(--yd-border)"}`,
              borderRadius: 12, padding: 8, minHeight: 320, display: "flex", flexDirection: "column", gap: 8,
            }}
          >
            <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "2px 4px 4px", borderBottom: `3px solid ${STAGE_STYLE[stage].edge}` }}>
              <span style={{ fontWeight: 700, fontSize: 13, color: "var(--yd-charcoal)" }}>{labelOf(meta.stages, stage)}</span>
              <span style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>{byStage[stage].length}</span>
            </header>
            {closed && <div style={{ fontSize: 11, color: "var(--yd-text-muted)", padding: "0 4px" }}>Last {CLOSED_DAYS} days</div>}
            {byStage[stage].map(e => (
              <button
                key={e.id} type="button"
                draggable={canMove && !closed}
                onDragStart={ev => { setDragId(e.id); ev.dataTransfer.effectAllowed = "move"; ev.dataTransfer.setData("text/plain", e.id); }}
                onDragEnd={() => { setDragId(""); setOver(""); }}
                onClick={() => onOpen(e.id)}
                style={{
                  textAlign: "left", cursor: canMove && !closed ? "grab" : "pointer",
                  background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 10,
                  padding: "9px 10px", boxShadow: "var(--yd-shadow-xs)", opacity: dragId === e.id ? 0.5 : 1,
                  font: "inherit", color: "inherit",
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 13, color: "var(--yd-charcoal)" }}>{e.childName}</div>
                <div style={{ fontSize: 12, color: "var(--yd-text-soft)" }}>
                  {[e.parentName, e.classSought].filter(Boolean).join(" · ")}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                  {e.followUp === "overdue" || e.followUp === "today"
                    ? <Badge variant={e.followUp === "overdue" ? "danger" : "warn"}>{followUpText(e)}</Badge>
                    : <span style={{ fontSize: 11, color: "var(--yd-text-muted)" }}>
                        {closed ? (e.stage === "lost" ? labelOf(meta.lostReasons, e.lostReason) : e.studentId) : `${daysSince(e.stageChangedAt)}d in stage`}
                      </span>}
                  {e.assignedTo && <span style={{ fontSize: 11, color: "var(--yd-text-muted)", marginLeft: "auto" }}>{e.assignedTo.name.split(" ")[0]}</span>}
                </div>
              </button>
            ))}
            {!byStage[stage].length && <div style={{ fontSize: 12, color: "var(--yd-text-muted)", textAlign: "center", padding: "18px 4px" }}>None</div>}
          </section>
        );
      })}
    </div>
  );
}
