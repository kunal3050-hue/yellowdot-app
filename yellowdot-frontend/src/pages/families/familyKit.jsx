/**
 * familyKit.jsx — small components shared by the Families list and profile.
 */
import { Monitor } from "lucide-react";
import { muted, sectionCard, sectionTitle } from "./familyFormat";

export function Section({ title, action, children, style }) {
  return (
    <section style={{ ...sectionCard, ...style }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
        <h2 style={sectionTitle}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Detail({ label, value }) {
  return (
    <div>
      <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--yd-text-muted)", textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 14, color: "var(--yd-charcoal)", wordBreak: "break-word" }}>{value || "—"}</div>
    </div>
  );
}

export function UseAComputer() {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
      <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
      <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open Families on a computer</h1>
      <p style={muted}>
        Families links brothers and sisters, their fees and their papers, so it is only available on a laptop or
        desktop. Sign in there with the same account.
      </p>
    </div>
  );
}
