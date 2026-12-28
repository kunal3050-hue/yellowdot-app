/** AuditView.jsx — a published audit, as head office and the school both see it. */
import { Badge } from "../../components/ui";
import { card, muted, fmtDate } from "../reportCenter/reportUtils";
import AuditPhotos from "./AuditPhotos";
import { RESULT, scoreText } from "./auditUtils";

export default function AuditView({ audit, loadPhoto }) {
  return (
    <div style={{ display: "grid", gap: 16, fontSize: 14 }}>
      <div style={{ ...card, padding: 16, display: "flex", gap: 20, flexWrap: "wrap", alignItems: "center" }}>
        <div><div style={muted}>Score</div><div style={{ fontSize: 28, fontWeight: 700 }}>{scoreText(audit.score)}</div></div>
        <div style={{ flex: "1 1 220px" }}>
          <div style={muted}>Visit on {fmtDate(audit.visitDate)}</div>
          {audit.summary && <p style={{ margin: "4px 0 0", whiteSpace: "pre-line" }}>{audit.summary}</p>}
        </div>
      </div>
      {audit.sections.map(s => (
        <section key={s.id} style={{ ...card, padding: 16 }}>
          <h2 style={{ fontSize: 15, margin: "0 0 4px" }}>{s.name}</h2>
          {s.points.map((p, i) => (
            <div key={p.id} style={{ padding: "10px 0", borderTop: i ? "1px solid var(--yd-border)" : "none", display: "grid", gap: 8 }}>
              <div style={{ display: "flex", gap: 12, justifyContent: "space-between", alignItems: "flex-start" }}>
                <span>{p.text}</span>
                <Badge variant={RESULT[p.result]?.tone}>{RESULT[p.result]?.label || "—"}</Badge>
              </div>
              {p.note && <div style={{ whiteSpace: "pre-line", color: "var(--yd-text-soft)" }}>{p.note}</div>}
              {p.dueDate && <div style={muted}>Fix by {fmtDate(p.dueDate)}</div>}
              <AuditPhotos ids={p.photos} load={id => loadPhoto(audit.auditId, id)} />
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
