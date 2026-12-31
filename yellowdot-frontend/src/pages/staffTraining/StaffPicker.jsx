/** StaffPicker.jsx — tick employees from a list, with everyone at once. */
import { Button } from "../../components/ui";

export default function StaffPicker({ staff, value, onChange, note }) {
  const toggle = id => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id]);
  const all = staff.every(s => value.includes(s.staffId));
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
        <span className="yd-label">{value.length} of {staff.length} ticked</span>
        <Button size="xs" variant="ghost" style={{ marginLeft: "auto" }} onClick={() => onChange(all ? [] : staff.map(s => s.staffId))}>{all ? "Clear" : "Everyone"}</Button>
      </div>
      <div style={{ border: "1px solid var(--yd-border)", borderRadius: 10, maxHeight: 240, overflowY: "auto", padding: "4px 12px" }}>
        {staff.map(s => (
          <label key={s.staffId} style={{ display: "flex", gap: 10, alignItems: "center", padding: "6px 0", fontSize: 13, cursor: "pointer" }}>
            <input type="checkbox" checked={value.includes(s.staffId)} onChange={() => toggle(s.staffId)} />
            <span>{s.name}{s.designationName && <span style={{ color: "var(--yd-text-muted)" }}> · {s.designationName}</span>}</span>
            {note && <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--yd-text-muted)" }}>{note(s)}</span>}
          </label>
        ))}
      </div>
    </div>
  );
}
