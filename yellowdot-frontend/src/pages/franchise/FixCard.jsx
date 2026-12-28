/** FixCard.jsx — one thing to fix with its history; `children` holds what can be done next. */
import { Badge } from "../../components/ui";
import { card, muted, fmtDate } from "../reportCenter/reportUtils";
import AuditPhotos from "./AuditPhotos";
import { fixStatus } from "./auditUtils";

export default function FixCard({ fix, loadPhoto, showSchool, children }) {
  const st = fixStatus(fix);
  const load = id => loadPhoto(fix.fixId, id);
  return (
    <article style={{ ...card, padding: 16, display: "grid", gap: 10, fontSize: 14 }}>
      <div style={{ display: "flex", gap: 12, justifyContent: "space-between", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px" }}>
          <div style={{ fontWeight: 700 }}>{fix.text}</div>
          <div style={muted}>{[showSchool && fix.name, fix.section, `audit of ${fmtDate(fix.visitDate)}`].filter(Boolean).join(" · ")}</div>
        </div>
        <div><Badge variant={st.tone}>{st.label}</Badge></div>
      </div>
      {fix.note && <div style={{ whiteSpace: "pre-line" }}>{fix.note}</div>}
      <AuditPhotos ids={fix.photos} load={load} label="audit photo" />
      {fix.rounds.map((r, i) => (
        <div key={i} style={{ paddingLeft: 12, borderLeft: "3px solid var(--yd-border)", display: "grid", gap: 8 }}>
          <div><strong>Proof sent {fmtDate(r.submittedAt.slice(0, 10))}</strong>{r.note && <div style={{ whiteSpace: "pre-line" }}>{r.note}</div>}</div>
          <AuditPhotos ids={r.photos} load={load} label="proof photo" />
          {r.returnReason && <div style={{ color: "var(--yd-danger)", whiteSpace: "pre-line" }}>Sent back: {r.returnReason}</div>}
        </div>
      ))}
      {children}
    </article>
  );
}
