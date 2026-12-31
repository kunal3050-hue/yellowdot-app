/**
 * HqFranchises.jsx — Franchise head office · the register
 * One entry per linked school: owner, territory, agreement and royalty terms.
 * Linking a school to the head office is done by the platform, not here.
 */
import { useCallback, useEffect, useState } from "react";
import { PageShell, PageHeader, Button, Badge, Modal, Input, Select, useToast } from "../../components/ui";
import { hq } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, th, td, inr, fmtDate } from "../reportCenter/reportUtils";
import { METHODS, renewalText, RENEWAL_TONE, termsText } from "./franchiseUtils";

export default function HqFranchises() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);   // null | a franchise | { schoolId, name } to add
  const { show } = useToast();

  const load = useCallback(async () => {
    setError("");
    try { setData(await hq.register()); }
    catch (e) { setError(await reportError(e, "Could not load the franchises.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  async function open(f) {
    try { await hq.openAgreement(f.franchiseId); }
    catch (e) { show(await reportError(e, "Could not open the agreement."), "error"); }
  }

  return (
    <PageShell header={<PageHeader title="Franchises" subtitle="Owners, agreements and royalty terms" />}>
      <ErrorLine error={error} onRetry={load} />
      {!data && !error && <p style={muted}>Loading…</p>}

      {data?.unregistered.length > 0 && (
        <section style={{ ...card, padding: "14px 16px", marginBottom: 16 }}>
          <h2 style={{ fontSize: 14, margin: "0 0 8px" }}>Schools without an agreement here</h2>
          {data.unregistered.map(s => (
            <div key={s.schoolId} style={{ display: "flex", gap: 12, alignItems: "center", padding: "4px 0" }}>
              <span style={{ flex: 1 }}>{s.name}{s.city && <span style={muted}> · {s.city}</span>}{s.ownerName && <span style={muted}> · opened for {s.ownerName}</span>}</span>
              <Button size="sm" variant="primary" onClick={() => setEditing(s)}>Add agreement</Button>
            </div>
          ))}
        </section>
      )}

      {data && data.franchises.length === 0 && data.unregistered.length === 0 && (
        <div style={{ ...card, padding: 32, textAlign: "center" }}>
          <p style={{ margin: "0 0 4px", fontWeight: 600 }}>No schools linked yet</p>
          <p style={{ ...muted, margin: 0 }}>Ask KUE BOXS Care to link your franchise schools to this account.</p>
        </div>
      )}

      {data?.franchises.length > 0 && (
        <div style={{ ...card, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left" }}>
                {["Franchise", "Owner", "Agreement", "Royalty", "Copy", ""].map(h => <th key={h} scope="col" style={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.franchises.map(f => (
                <tr key={f.franchiseId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                  <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 600 }}>
                    {f.name}
                    {f.territory && <div style={{ ...muted, fontWeight: 400 }}>{f.territory}</div>}
                    {!f.linked && <Badge variant="danger">No longer linked</Badge>}
                  </th>
                  <td style={td}>{f.ownerName}<div style={muted}>{[f.ownerPhone, f.ownerEmail].filter(Boolean).join(" · ")}</div></td>
                  <td style={td}>
                    <Badge variant={RENEWAL_TONE[f.renewal.state]}>{renewalText(f.renewal)}</Badge>
                    <div style={{ ...muted, marginTop: 4 }}>{fmtDate(f.startDate)} to {fmtDate(f.endDate)}</div>
                  </td>
                  <td style={td}>{termsText(f.terms)}{f.franchiseFee > 0 && <div style={muted}>Franchise fee {inr(f.franchiseFee)}</div>}</td>
                  <td style={td}>{f.agreement ? <Button size="xs" variant="ghost" onClick={() => open(f)}>Download</Button> : <span style={muted}>None</span>}</td>
                  <td style={{ ...td, textAlign: "right" }}><Button size="sm" onClick={() => setEditing(f)}>Edit</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <FranchiseForm key={editing.schoolId} franchise={editing} onClose={() => setEditing(null)}
          onSaved={message => { setEditing(null); show(message, "success"); load(); }} />
      )}
    </PageShell>
  );
}

const BLANK = { method: "percent", rate: "", minimum: "", gstPercent: "" };
const shown = v => (v ? String(v) : "");

function FranchiseForm({ franchise: f, onClose, onSaved }) {
  const isNew = !f.franchiseId;
  const [v, setV] = useState({
    ownerName: f.ownerName || "", ownerPhone: f.ownerPhone || "", ownerEmail: f.ownerEmail || "", territory: f.territory || "",
    franchiseFee: shown(f.franchiseFee), startDate: f.startDate || "", endDate: f.endDate || "", status: f.status || "active", notes: f.notes || "",
  });
  const [terms, setTerms] = useState(f.terms ? { method: f.terms.method, rate: shown(f.terms.rate), minimum: shown(f.terms.minimum), gstPercent: shown(f.terms.gstPercent) } : BLANK);
  const [savedId, setSavedId] = useState(f.franchiseId || null);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = k => e => setV(x => ({ ...x, [k]: e.target.value }));
  const setT = k => e => setTerms(x => ({ ...x, [k]: e.target.value }));

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = { ...v, terms, schoolId: f.schoolId };
    let id = savedId;
    try {
      if (id) await hq.save(id, body);
      else { id = (await hq.add(body)).franchiseId; setSavedId(id); }   // a retry after a failed upload must not add it twice
      if (file) await hq.uploadAgreement(id, file);
      onSaved(isNew ? `${f.name} added.` : `${f.name} saved.`);
    } catch (err) {
      setError(await reportError(err, "Could not save. Please try again."));
      setBusy(false);
    }
  }

  const two = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 };
  const rateLabel = terms.method === "percent" ? "Royalty %" : terms.method === "per_child" ? "Royalty per child (₹)" : "Royalty a month (₹)";
  return (
    <Modal isOpen onClose={onClose} title={f.name} size="wide" closeOnBackdrop={false}
      footer={<>
        <Button size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button size="sm" variant="primary" type="submit" form="franchise-form" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
      </>}>
      <form id="franchise-form" onSubmit={save}>
        <ErrorLine error={error} />
        <div style={two}>
          <Input label="Owner's name" value={v.ownerName} onChange={set("ownerName")} required maxLength={100} />
          <Input label="Territory" value={v.territory} onChange={set("territory")} maxLength={200} placeholder="e.g. Nerul and Seawoods" />
          <Input label="Owner's phone" value={v.ownerPhone} onChange={set("ownerPhone")} maxLength={20} />
          <Input label="Owner's email" type="email" value={v.ownerEmail} onChange={set("ownerEmail")} maxLength={120} />
          <Input label="Agreement starts" type="date" value={v.startDate} onChange={set("startDate")} required />
          <Input label="Agreement ends" type="date" value={v.endDate} onChange={set("endDate")} required />
        </div>
        <div style={two}>
          <Select label="Royalty worked out as" value={terms.method} onChange={setT("method")} options={METHODS} />
          <Input label={rateLabel} type="number" min="0" step="0.01" max={terms.method === "percent" ? 100 : undefined} value={terms.rate} onChange={setT("rate")} />
          {terms.method !== "fixed" && <Input label="Minimum a month (₹)" type="number" min="0" step="0.01" value={terms.minimum} onChange={setT("minimum")} hint="Leave empty for none" />}
          <Input label="GST on the royalty (%)" type="number" min="0" max="40" step="0.01" value={terms.gstPercent} onChange={setT("gstPercent")} hint="Leave empty for no GST line" />
        </div>
        <p style={{ ...muted, margin: "0 0 14px" }}>New terms apply to statements prepared from now on. Issued statements do not change.</p>
        <div style={two}>
          <Input label="One-time franchise fee (₹)" type="number" min="0" step="0.01" value={v.franchiseFee} onChange={set("franchiseFee")} hint="For your record; not billed here" />
          <Select label="Status" value={v.status} onChange={set("status")} options={[{ value: "active", label: "Active" }, { value: "ended", label: "Ended" }]} />
        </div>
        <label className="yd-label" htmlFor="franchise-file">Agreement copy (PDF, photo or Word, up to 10 MB)</label>
        <input id="franchise-file" type="file" accept=".pdf,.doc,.docx,image/jpeg,image/png,image/webp" onChange={e => setFile(e.target.files?.[0] || null)} style={{ display: "block", margin: "6px 0 4px" }} />
        <p style={{ ...muted, margin: "0 0 14px" }}>{f.agreement ? `Current file: ${f.agreement.fileName}. A new file replaces it. ` : ""}The franchise owner can download this copy.</p>
        <label className="yd-label" htmlFor="franchise-notes">Notes (only head office sees these)</label>
        <textarea id="franchise-notes" className="yd-input" rows={3} maxLength={2000} value={v.notes} onChange={set("notes")} style={{ width: "100%", height: "auto" }} />
      </form>
    </Modal>
  );
}
