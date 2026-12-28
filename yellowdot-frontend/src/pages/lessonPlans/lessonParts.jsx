/** lessonParts.jsx — small pieces shared by the Lesson Plans page and its tabs. */
import { BookOpen } from "lucide-react";

const smallCaps = { fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: "var(--yd-text-muted)" };

export function Section({ title, children }) {
  return (
    <div>
      <div style={{ ...smallCaps, marginBottom: 4 }}>{title}</div>
      <div style={{ whiteSpace: "pre-line", lineHeight: 1.5 }}>{children}</div>
    </div>
  );
}

export function Chip({ active, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} style={{
      padding: "5px 12px", borderRadius: 99, fontSize: 13, cursor: "pointer", fontWeight: active ? 700 : 500,
      border: `1.5px solid ${active ? "var(--yd-yellow)" : "var(--yd-border)"}`,
      background: active ? "var(--yd-yellow-light)" : "var(--yd-surface)", color: "var(--yd-charcoal)", whiteSpace: "nowrap",
    }}>{children}</button>
  );
}

export function Empty({ icon: Icon = BookOpen, text, action }) {
  return (
    <div style={{ textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14 }}>
      <Icon size={28} style={{ display: "block", margin: "0 auto 8px", opacity: 0.6 }} />
      <p style={{ margin: 0, fontSize: 14 }}>{text}</p>
      {action && <div style={{ marginTop: 12 }}>{action}</div>}
    </div>
  );
}
