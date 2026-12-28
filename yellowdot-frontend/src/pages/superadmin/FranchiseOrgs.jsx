/**
 * FranchiseOrgs.jsx — Platform console · Franchise head offices
 * ─────────────────────────────────────────────────────────────────────
 * Creates a head office login (one or more emails) and links franchise schools
 * to it. The link is what lets a head office see a school's totals; it never
 * opens the school itself. developer / super_admin only, as the API enforces.
 */
import { useCallback, useEffect, useState } from "react";
import { Button, Badge, Modal, Input, Select, useToast } from "../../components/ui";
import { orgs as api } from "../../services/franchiseService";
import { tenantService } from "../../services/tenantService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted } from "../reportCenter/reportUtils";

const idOf = t => t.tenantId || t.id;
const parseEmails = text => [...new Set(text.split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean))];

export default function FranchiseOrgs() {
  const [list, setList] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [editing, setEditing] = useState(null);   // null | {} | org
  const [error, setError] = useState("");
  const { show } = useToast();

  const load = useCallback(async () => {
    setError("");
    try {
      const [o, t] = await Promise.all([api.list(), tenantService.list()]);
      setList(o);
      setTenants((t.tenants || []).slice().sort((a, b) => (a.schoolName || idOf(a)).localeCompare(b.schoolName || idOf(b))));
    } catch (e) { setError(await reportError(e, "Could not load head offices.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const nameOf = id => tenants.find(t => idOf(t) === id)?.schoolName || id;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 24, margin: 0 }}>Franchise Head Offices</h1>
          <p style={{ ...muted, margin: "4px 0 0", maxWidth: 640 }}>
            A head office signs in with its own email and sees monthly totals for the schools linked here. It can never open a school, or see a child's name, salaries, expenses or profit.
          </p>
        </div>
        <Button variant="primary" onClick={() => setEditing({})}>New head office</Button>
      </div>
      <ErrorLine error={error} onRetry={load} />
      {!list && !error && <p style={muted}>Loading…</p>}
      {list?.length === 0 && <div style={{ ...card, padding: 32, textAlign: "center" }}>No head offices yet.</div>}
      <div style={{ display: "grid", gap: 12 }}>
        {(list || []).map(o => (
          <div key={o.orgId} style={{ ...card, padding: 16, display: "flex", gap: 16 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 style={{ fontSize: 16, margin: "0 0 6px" }}>{o.name} {o.status === "inactive" && <Badge variant="danger">Sign-in off</Badge>}</h2>
              <div style={muted}>Signs in: {o.memberEmails.join(", ")}</div>
              <div style={muted}>Schools: {o.schoolIds.map(nameOf).join(", ") || "none linked"}</div>
            </div>
            <div><Button size="sm" onClick={() => setEditing(o)}>Edit</Button></div>
          </div>
        ))}
      </div>
      {editing && (
        <OrgForm org={editing} tenants={tenants} taken={(list || []).filter(o => o.orgId !== editing.orgId)} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); show("Head office saved.", "success"); load(); }} />
      )}
    </div>
  );
}

function OrgForm({ org, tenants, taken, onClose, onSaved }) {
  const [name, setName] = useState(org.name || "");
  const [emails, setEmails] = useState((org.memberEmails || []).join("\n"));
  const [status, setStatus] = useState(org.status || "active");
  const [schoolIds, setSchoolIds] = useState(org.schoolIds || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toggle = id => setSchoolIds(l => (l.includes(id) ? l.filter(x => x !== id) : [...l, id]));
  const ownerOf = id => taken.find(o => o.schoolIds.includes(id))?.name;

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const body = { name, memberEmails: parseEmails(emails), schoolIds, status };
    try { await (org.orgId ? api.update(org.orgId, body) : api.create(body)); onSaved(); }
    catch (err) { setError(await reportError(err, "Could not save.")); setBusy(false); }
  }

  return (
    <Modal isOpen onClose={onClose} title={org.orgId ? `Edit ${org.name}` : "New head office"} closeOnBackdrop={false}
      footer={<>
        <Button size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button size="sm" variant="primary" type="submit" form="org-form" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
      </>}>
      <form id="org-form" onSubmit={save} style={{ display: "grid", gap: 14 }}>
        <ErrorLine error={error} />
        <Input label="Brand name" value={name} onChange={e => setName(e.target.value)} maxLength={80} required />
        <div>
          <label className="yd-label" htmlFor="org-emails">Who signs in (one email per line)</label>
          <textarea id="org-emails" className="yd-input" rows={3} value={emails} onChange={e => setEmails(e.target.value)} required style={{ width: "100%", height: "auto" }} />
          <p style={{ ...muted, margin: "4px 0 0" }}>They use "Sign in with Google" on the normal login page. An email already used by a school, a parent or the platform cannot be used.</p>
        </div>
        <fieldset style={{ border: "1px solid var(--yd-border)", borderRadius: 8, padding: 12, maxHeight: 240, overflowY: "auto" }}>
          <legend className="yd-label">Franchise schools ({schoolIds.length})</legend>
          {tenants.map(t => {
            const other = ownerOf(idOf(t));
            return (
              <label key={idOf(t)} style={{ display: "flex", gap: 8, padding: "4px 0", fontSize: 14, opacity: other ? 0.55 : 1 }}>
                <input type="checkbox" checked={schoolIds.includes(idOf(t))} disabled={!!other} onChange={() => toggle(idOf(t))} />
                {t.schoolName || idOf(t)} {other && <span style={muted}>with {other}</span>}
              </label>
            );
          })}
        </fieldset>
        {org.orgId && <Select label="Sign-in" value={status} onChange={e => setStatus(e.target.value)} options={[{ value: "active", label: "On" }, { value: "inactive", label: "Off" }]} />}
      </form>
    </Modal>
  );
}
