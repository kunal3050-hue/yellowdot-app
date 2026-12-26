// Shared UI for Teacher Allocation and Classroom Allocation.

// ── Shared UI components ───────────────────────────────────────────────────────
export function StatTile({ label, value, sub, accent }) {
  return (
    <div className="yd-card" style={{ flex: 1, minWidth: 160, padding: "18px 20px" }}>
      <div style={{ fontSize: 26, fontWeight: 700, color: accent || "#1C1917", letterSpacing: "-0.03em" }}>{value}</div>
      <div style={{ fontSize: 13, fontWeight: 600, color: "#57534E", marginTop: 2 }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: "#A8A29E", marginTop: 3 }}>{sub}</div>}
    </div>
  );
}

export function StatusBadge({ status }) {
  const map = {
    Active:   { bg: "#DCFCE7", color: "#15803D" },
    Inactive: { bg: "#FEF9C3", color: "#854D0E" },
  };
  const s = map[status] || { bg: "#F5F3EF", color: "#57534E" };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 10px",
      borderRadius: 99, fontSize: 11, fontWeight: 600, background: s.bg, color: s.color }}>
      {status}
    </span>
  );
}

export function SortIcon({ active, dir }) {
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 1,
      verticalAlign: "middle", marginLeft: 4, opacity: active ? 1 : 0.3 }}>
      <svg viewBox="0 0 8 5" width={8} height={5} fill={active && dir === "asc" ? "#1C1917" : "#A8A29E"}><path d="M4 0L8 5H0z"/></svg>
      <svg viewBox="0 0 8 5" width={8} height={5} fill={active && dir === "desc" ? "#1C1917" : "#A8A29E"}><path d="M4 5L0 0h8z"/></svg>
    </span>
  );
}

export function FormField({ label, required, error, children }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <label style={{ fontSize: 11, fontWeight: 600, color: "#57534E", textTransform: "uppercase", letterSpacing: "0.05em" }}>
        {label}{required && <span style={{ color: "#EF4444", marginLeft: 2 }}>*</span>}
      </label>
      {children}
      {error && <span style={{ fontSize: 11, color: "#EF4444", marginTop: 2 }}>{error}</span>}
    </div>
  );
}

export function InfoRow({ label, value }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start",
      padding: "8px 0", borderBottom: "1px solid #F5F3EF" }}>
      <span style={{ fontSize: 12, color: "#A8A29E", fontWeight: 500, minWidth: 120 }}>{label}</span>
      <span style={{ fontSize: 13, color: "#1C1917", fontWeight: 500, textAlign: "right" }}>{value || "—"}</span>
    </div>
  );
}

export function ConflictWarning({ message }) {
  return (
    <div style={{ display: "flex", gap: 10, padding: "10px 14px", background: "#FEF3C7",
      border: "1px solid #FDE68A", borderRadius: 8 }}>
      <svg viewBox="0 0 20 20" width={16} height={16} fill="#D97706" style={{ flexShrink: 0, marginTop: 1 }}>
        <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd"/>
      </svg>
      <span style={{ fontSize: 12, color: "#92400E", lineHeight: 1.5 }}>{message}</span>
    </div>
  );
}

export function ConfirmDialog({ title, message, onConfirm, onCancel }) {
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.35)", backdropFilter: "blur(2px)" }} onClick={onCancel} />
      <div className="yd-card" style={{ position: "relative", width: 400, padding: "28px 28px 24px", zIndex: 1 }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: "#1C1917", marginBottom: 8 }}>{title}</div>
        <div style={{ fontSize: 13, color: "#78716C", lineHeight: 1.6 }}>{message}</div>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 24 }}>
          <button className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
          <button className="btn btn-danger btn-sm" onClick={onConfirm}>Remove</button>
        </div>
      </div>
    </div>
  );
}

export function EmptyState({ message }) {
  return (
    <tr><td colSpan={99}>
      <div style={{ textAlign: "center", padding: "48px 24px" }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: "#57534E", marginBottom: 4 }}>No Allocations Found</div>
        <div style={{ fontSize: 12, color: "#A8A29E" }}>{message}</div>
      </div>
    </td></tr>
  );
}

function PagBtn({ children, active, disabled, onClick }) {
  return (
    <button onClick={onClick} disabled={disabled}
      style={{ minWidth: 32, height: 32, padding: "0 8px", borderRadius: 8, border: "none",
        cursor: disabled ? "not-allowed" : "pointer",
        background: active ? "#1C1917" : "transparent",
        color: active ? "#fff" : disabled ? "#D6D3D1" : "#57534E",
        fontSize: 13, fontWeight: 500, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
      {children}
    </button>
  );
}

export function Pagination({ page, total, perPage, onChange }) {
  const pages = Math.ceil(total / perPage) || 1;
  const start = (page - 1) * perPage + 1;
  const end   = Math.min(page * perPage, total);
  const pageNums = Array.from({ length: Math.min(pages, 5) }, (_, i) => {
    if (pages <= 5) return i + 1;
    if (page <= 3)  return i + 1;
    if (page >= pages - 2) return pages - 4 + i;
    return page - 2 + i;
  });
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center",
      padding: "12px 20px 16px", flexWrap: "wrap", gap: 8 }}>
      <span style={{ fontSize: 12, color: "#A8A29E" }}>
        {total === 0 ? "0 results" : `${start}–${end} of ${total}`}
      </span>
      <div style={{ display: "flex", gap: 4 }}>
        <PagBtn disabled={page <= 1} onClick={() => onChange(page - 1)}>‹</PagBtn>
        {pageNums.map(p => <PagBtn key={p} active={p === page} onClick={() => onChange(p)}>{p}</PagBtn>)}
        <PagBtn disabled={page >= pages} onClick={() => onChange(page + 1)}>›</PagBtn>
      </div>
    </div>
  );
}
