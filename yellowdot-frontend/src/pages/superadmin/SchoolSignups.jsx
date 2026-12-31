/**
 * SchoolSignups.jsx — Platform console · Sign-ups
 * ─────────────────────────────────────────────────────────────────────
 * Make a link for a new preschool, send it, and approve what the school fills
 * in. Approving creates the school and the owner's login. Only developer /
 * super_admin, matching /api/school-signups.
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import signups, { signupError, signupLink } from "../../services/schoolSignupService";
import { usePlans } from "../../hooks/usePlans";
import { longDay, trialDates, trialPrice } from "../../config/trialOffer";
import { signupMessage } from "../../config/signupMessage";

const S = {
  page: { padding: "28px 32px", maxWidth: 1000, margin: "0 auto" },
  h1: { fontSize: 24, fontWeight: 700, color: "#1C1917", margin: 0 },
  sub: { color: "#78716C", margin: "4px 0 0", fontSize: 14, maxWidth: 620 },
  primary: { background: "#F5C518", color: "#1C1917", border: "none", borderRadius: 8, padding: "9px 18px", fontWeight: 700, cursor: "pointer", fontSize: 14, whiteSpace: "nowrap" },
  ghost: { background: "transparent", color: "#44403C", border: "1.5px solid #E7E2D9", borderRadius: 8, padding: "8px 14px", fontWeight: 600, cursor: "pointer", fontSize: 13, textDecoration: "none", display: "inline-block" },
  danger: { background: "transparent", color: "#DC2626", border: "1.5px solid #FECACA", borderRadius: 8, padding: "8px 14px", fontWeight: 600, cursor: "pointer", fontSize: 13 },
  card: { background: "#FFFFFF", border: "1px solid #E7E2D9", borderRadius: 12, padding: 20, marginBottom: 12 },
  error: { background: "#FEE2E2", color: "#B91C1C", border: "1px solid #FECACA", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 16 },
  label: { display: "block", fontSize: 13, fontWeight: 600, color: "#44403C" },
  input: { width: "100%", marginTop: 6, padding: "8px 12px", border: "1.5px solid #E7E2D9", borderRadius: 8, fontSize: 14, boxSizing: "border-box", fontFamily: "inherit", background: "#FFF" },
  muted: { color: "#78716C", fontSize: 13 },
  row: { display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 },
};

const STATES = {
  submitted: ["Waiting for your approval", "#FEF9C3", "#854D0E"],
  open:      ["Not filled in yet", "#F5F5F4", "#44403C"],
  changes:   ["Sent back for changes", "#FFEDD5", "#9A3412"],
  approved:  ["School created", "#DCFCE7", "#166534"],
  cancelled: ["Cancelled", "#F5F5F4", "#78716C"],
  expired:   ["Link expired", "#F5F5F4", "#78716C"],
};
const stateOf = s => (s.expired ? "expired" : s.status);
const ORDER = Object.keys(STATES);

export default function SchoolSignups() {
  const [list, setList] = useState(null);
  const [making, setMaking] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => signups.list().then(l => { setList(l); setError(""); })
    .catch(e => { setError(signupError(e, "Could not load the sign-ups.")); setList(l => l || []); }), []);
  useEffect(() => { load(); }, [load]);

  const replace = s => setList(l => l.map(x => (x.id === s.id ? s : x)));
  const sorted = (list || []).slice().sort((a, b) => ORDER.indexOf(stateOf(a)) - ORDER.indexOf(stateOf(b)));

  return (
    <div style={S.page}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 24, flexWrap: "wrap" }}>
        <div>
          <h1 style={S.h1}>Sign-ups</h1>
          <p style={S.sub}>Send a new preschool a link to fill in its details. The school is created only when you approve.</p>
        </div>
        {!making && <button style={S.primary} onClick={() => setMaking(true)}>+ New link</button>}
      </div>

      {error && <div style={S.error} role="alert">{error}</div>}
      {making && <NewLink onCancel={() => setMaking(false)} onMade={s => { setMaking(false); setList(l => [s, ...(l || [])]); }} />}
      {list === null && <p style={S.muted}>Loading…</p>}
      {list?.length === 0 && !making && !error && <div style={{ ...S.card, textAlign: "center", padding: 32 }}><p style={{ margin: 0, fontWeight: 600 }}>No links yet</p></div>}
      {sorted.map(s => <Signup key={s.id} s={s} onChange={replace} />)}
    </div>
  );
}

/** Three months from the first of the next April, unless changed. */
function nextTrial() {
  const today = new Date();
  const year = today.getFullYear() + (today.getMonth() >= 3 ? 1 : 0);
  return { startsOn: `${year}-04-01`, endsOn: `${year}-06-30` };
}

function NewLink({ onCancel, onMade }) {
  const plans = (usePlans()?.plans || []).filter(p => p.id !== "trial");
  const [f, setF] = useState({ schoolName: "", whatsapp: "", plan: "professional", ...nextTrial(), price: null, priceBasis: "month", payNote: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = key => e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); };
  // The package's own monthly price until another is typed.
  const listPrice = plans.find(p => p.id === f.plan)?.monthly;
  const price = f.price ?? (f.priceBasis === "month" ? listPrice ?? "" : "");

  async function save(e) {
    e.preventDefault();
    setSaving(true); setError("");
    const { schoolName, whatsapp, plan, startsOn, endsOn, priceBasis, payNote } = f;
    try { onMade(await signups.create({ schoolName, whatsapp, offer: { plan, startsOn, endsOn, priceBasis, payNote, price: price === "" ? null : Number(price) } })); }
    catch (err) { setError(signupError(err, "Could not make the link.")); setSaving(false); }
  }

  return (
    <form onSubmit={save} style={S.card}>
      {error && <div style={S.error} role="alert">{error}</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 14 }}>
        <label style={S.label}>School name<input required autoFocus maxLength={100} value={f.schoolName} onChange={set("schoolName")} style={S.input} /></label>
        <label style={S.label}>School's WhatsApp number<input required type="tel" maxLength={20} placeholder="98765 43210" value={f.whatsapp} onChange={set("whatsapp")} style={S.input} /></label>
        <label style={S.label}>Trial starts<input required type="date" value={f.startsOn} onChange={set("startsOn")} style={S.input} /></label>
        <label style={S.label}>Last day of trial<input required type="date" value={f.endsOn} onChange={set("endsOn")} style={S.input} /></label>
        <label style={S.label}>Package
          <select value={f.plan} onChange={set("plan")} style={S.input}>{plans.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        </label>
        <label style={S.label}>Price before GST (₹)<input required type="number" min={0} step={1} value={price} onChange={set("price")} style={S.input} /></label>
        <label style={S.label}>Price is
          <select value={f.priceBasis} onChange={set("priceBasis")} style={S.input}><option value="month">Per month</option><option value="total">For the whole trial</option></select>
        </label>
        <label style={{ ...S.label, gridColumn: "1 / -1" }}>How to pay (optional; the school sees this)<textarea rows={2} maxLength={500} value={f.payNote} onChange={set("payNote")} style={{ ...S.input, resize: "vertical" }} /></label>
      </div>
      <div style={S.row}>
        <button type="submit" style={S.primary} disabled={saving}>{saving ? "Making…" : "Make link"}</button>
        <button type="button" style={S.ghost} onClick={onCancel} disabled={saving}>Close</button>
      </div>
    </form>
  );
}

function Signup({ s, onChange }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState(null);   // null = not sending back
  const [copied, setCopied] = useState(false);
  const d = s.details;
  const [label, bg, color] = STATES[stateOf(s)];
  const link = signupLink(s.id);
  const live = !s.expired && s.status !== "cancelled";
  // Links made before the number was asked for let WhatsApp ask who to send to.
  const chat = `https://wa.me/${s.whatsapp || ""}?text=${encodeURIComponent(signupMessage(s, link))}`;

  async function run(what, call) {
    setBusy(what); setError("");
    try { onChange(await call()); setNote(null); }
    catch (e) { setError(signupError(e, "That did not work. Please try again.")); }
    finally { setBusy(""); }
  }
  const copy = () => navigator.clipboard.writeText(link)
    .then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); })
    .catch(() => window.prompt("Copy this link:", link));
  const approve = () => window.confirm(`Create ${d.schoolName} and give ${d.email} the owner's login?`) && run("approve", () => signups.approve(s.id));
  const cancel  = () => window.confirm(`Cancel ${s.schoolName}'s link? It will stop working.`) && run("cancel", () => signups.cancel(s.id));

  return (
    <section style={S.card} aria-label={d?.schoolName || s.schoolName}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: "#1C1917" }}>{d?.schoolName || s.schoolName}</h2>
        <span style={{ background: bg, color, borderRadius: 20, padding: "2px 10px", fontSize: 12, fontWeight: 600 }}>{label}</span>
      </div>
      <p style={{ ...S.muted, margin: "6px 0 0" }}>{s.packageName} · {trialDates(s.offer)} · {trialPrice(s.offer)}</p>
      {s.whatsapp && s.status !== "cancelled" && <p style={{ ...S.muted, margin: "4px 0 0" }}>WhatsApp +{s.whatsapp}</p>}
      {["open", "changes"].includes(s.status) && live && <p style={{ ...S.muted, margin: "4px 0 0" }}>Link works until {longDay(s.expiresAt.slice(0, 10))}</p>}
      {s.status === "changes" && <p style={{ ...S.muted, margin: "4px 0 0" }}>You asked: {s.note}</p>}

      {d && s.status !== "cancelled" && (
        <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px 20px", margin: "14px 0 0", fontSize: 14 }}>
          <Item name="Google email (signs in with this)">{d.email}</Item>
          <Item name="Contact number">{d.phone}</Item>
          <Item name="Address">{d.address}</Item>
          <Item name="Logo">{d.logoUrl ? <img src={d.logoUrl} alt={`${d.schoolName} logo`} style={{ width: 64, height: 64, objectFit: "contain" }} /> : "Not given"}</Item>
        </dl>
      )}

      {error && <div style={{ ...S.error, margin: "14px 0 0" }} role="alert">{error}</div>}

      {note !== null ? (
        <form onSubmit={e => { e.preventDefault(); run("changes", () => signups.changes(s.id, note)); }} style={{ marginTop: 14 }}>
          <label style={S.label}>What should the school change?<textarea required autoFocus rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} style={{ ...S.input, resize: "vertical" }} /></label>
          <div style={S.row}>
            <button type="submit" style={S.primary} disabled={!!busy}>{busy ? "Sending…" : "Send back"}</button>
            <button type="button" style={S.ghost} onClick={() => setNote(null)}>Close</button>
          </div>
        </form>
      ) : live && (
        <div style={S.row}>
          {s.status === "submitted" && <>
            <button style={S.primary} onClick={approve} disabled={!!busy}>{busy === "approve" ? "Creating…" : "Approve and create"}</button>
            <button style={S.ghost} onClick={() => setNote("")} disabled={!!busy}>Ask for changes</button>
          </>}
          {s.status === "approved" && <button style={S.ghost} onClick={() => navigate(`/platform/tenants/${s.schoolId}`)}>Open school</button>}
          {s.status !== "submitted" && <>
            <a style={s.status === "approved" ? S.ghost : { ...S.ghost, ...S.primary }} href={chat} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>
            <button style={S.ghost} onClick={copy}>{copied ? "Copied" : "Copy link"}</button>
          </>}
          {s.status !== "approved" && <button style={S.danger} onClick={cancel} disabled={!!busy}>Cancel link</button>}
        </div>
      )}
    </section>
  );
}

function Item({ name, children }) {
  return <div style={{ minWidth: 0 }}><dt style={{ ...S.muted, fontSize: 12 }}>{name}</dt><dd style={{ margin: "2px 0 0", color: "#1C1917", overflowWrap: "anywhere" }}>{children}</dd></div>;
}
