/**
 * CentreGroups.jsx — Platform console · Centre groups
 * ─────────────────────────────────────────────────────────────────────
 * A centre group says "these schools are run by the same owners". It is the
 * only thing that lets an owner see another school's figures on the
 * Multi-branch Dashboard, so it lives here, in the operator console, and only
 * developer / super_admin may open it (the backend's /api/centre-groups
 * guard decides; this page mirrors it).
 *
 * An owner sees the group's centres only while signed in to one of them with
 * an email listed here. Removing an email or a school takes effect on the
 * owner's next page load.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { tenantService } from "../../services/tenantService";

const MIN_SCHOOLS = 2;
const MAX_SCHOOLS = 20;
const MAX_OWNERS = 20;

const S = {
  page: { padding: "28px 32px", maxWidth: 1100, margin: "0 auto" },
  h1: { fontSize: 24, fontWeight: 700, color: "#1C1917", margin: 0 },
  sub: { color: "#78716C", margin: "4px 0 0", fontSize: 14, maxWidth: 640 },
  primary: { background: "#F5C518", color: "#1C1917", border: "none", borderRadius: 8, padding: "10px 20px", fontWeight: 700, cursor: "pointer", fontSize: 14, whiteSpace: "nowrap", flexShrink: 0 },
  ghost: { background: "transparent", color: "#44403C", border: "1.5px solid #E7E2D9", borderRadius: 8, padding: "6px 12px", fontWeight: 600, cursor: "pointer", fontSize: 13 },
  danger: { background: "transparent", color: "#DC2626", border: "1.5px solid #FECACA", borderRadius: 8, padding: "6px 12px", fontWeight: 600, cursor: "pointer", fontSize: 13 },
  card: { background: "#FFFFFF", border: "1px solid #E7E2D9", borderRadius: 12, padding: 20 },
  error: { background: "#FEE2E2", color: "#B91C1C", border: "1px solid #FECACA", borderRadius: 8, padding: "10px 14px", fontSize: 13, marginBottom: 16 },
  label: { display: "block", fontSize: 13, fontWeight: 600, color: "#44403C", marginBottom: 6 },
  input: { width: "100%", padding: "8px 12px", border: "1.5px solid #E7E2D9", borderRadius: 8, fontSize: 14, boxSizing: "border-box", fontFamily: "inherit" },
  chip: { display: "inline-block", background: "#F5F5F4", color: "#44403C", borderRadius: 20, padding: "2px 10px", fontSize: 12, fontWeight: 600, margin: "0 6px 6px 0" },
  muted: { color: "#78716C", fontSize: 13 },
};

/** Emails typed one per line or separated by commas/spaces. */
const parseEmails = text => [...new Set(String(text || "").split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(Boolean))];

export default function CentreGroups() {
  const [groups, setGroups] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);   // null | "new" | group

  const load = useCallback(async () => {
    setError("");
    try {
      const [g, t] = await Promise.all([tenantService.centreGroups.list(), tenantService.list()]);
      setGroups(g);
      setTenants((t.tenants || []).slice().sort((a, b) => (a.schoolName || a.tenantId).localeCompare(b.schoolName || b.tenantId)));
    } catch (e) {
      setError(e.message || "Could not load centre groups.");
      setGroups(g => g || []);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const nameOf = useMemo(() => {
    const m = new Map(tenants.map(t => [t.tenantId || t.id, t.schoolName || t.tenantId || t.id]));
    return id => m.get(id) || id;
  }, [tenants]);
  const known = useMemo(() => new Set(tenants.map(t => t.tenantId || t.id)), [tenants]);

  async function remove(group) {
    if (!window.confirm(`Delete "${group.name}"? Its owners will see only the centre they are signed in to.`)) return;
    try {
      await tenantService.centreGroups.remove(group.groupId);
      load();
    } catch (e) {
      setError(e.message || "Could not delete the group.");
    }
  }

  return (
    <div style={S.page}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 24 }}>
        <div>
          <h1 style={S.h1}>Centre Groups</h1>
          <p style={S.sub}>
            Link schools run by the same owners so they can compare them on the Multi-branch Dashboard.
            An owner sees a group's centres only while signed in to one of them with an email listed here.
          </p>
        </div>
        {!editing && <button style={S.primary} onClick={() => setEditing("new")}>+ New group</button>}
      </div>

      {error && <div style={S.error} role="alert">{error}</div>}

      {editing && (
        <GroupForm
          key={editing === "new" ? "new" : editing.groupId}
          group={editing === "new" ? null : editing}
          tenants={tenants}
          nameOf={nameOf}
          onCancel={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}

      {groups === null && <p style={S.muted}>Loading…</p>}
      {groups && groups.length === 0 && !editing && (
        <div style={{ ...S.card, textAlign: "center", padding: 32 }}>
          <p style={{ margin: "0 0 4px", fontWeight: 600 }}>No centre groups yet</p>
          <p style={{ ...S.muted, margin: 0 }}>Each centre must first exist as its own preschool. Then group them here.</p>
        </div>
      )}

      <div style={{ display: "grid", gap: 12 }}>
        {(groups || []).map(g => (
          <div key={g.groupId} style={S.card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ fontSize: 16, fontWeight: 700, margin: "0 0 10px", color: "#1C1917" }}>{g.name}</h2>
                <div style={{ ...S.muted, marginBottom: 4 }}>Centres ({g.schoolIds.length})</div>
                <div>
                  {g.schoolIds.map(id => (
                    <span key={id} style={{ ...S.chip, ...(known.has(id) ? null : { background: "#FEE2E2", color: "#B91C1C" }) }}
                      title={known.has(id) ? id : "This school no longer exists"}>
                      {nameOf(id)}
                    </span>
                  ))}
                </div>
                <div style={{ ...S.muted, margin: "6px 0 4px" }}>Owners</div>
                <div>{g.ownerEmails.map(e => <span key={e} style={S.chip}>{e}</span>)}</div>
              </div>
              <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
                <button style={S.ghost} onClick={() => setEditing(g)} disabled={!!editing}>Edit</button>
                <button style={S.danger} onClick={() => remove(g)} disabled={!!editing}>Delete</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function GroupForm({ group, tenants, nameOf, onCancel, onSaved }) {
  const [name, setName] = useState(group?.name || "");
  const [schoolIds, setSchoolIds] = useState(group?.schoolIds || []);
  const [emails, setEmails] = useState((group?.ownerEmails || []).join("\n"));
  const [filter, setFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const owners = parseEmails(emails);
  const chosen = new Set(schoolIds);
  // Schools already in the group that are no longer tenants stay listed, so
  // they can be removed rather than silently dropped.
  const missing = schoolIds.filter(id => !tenants.some(t => (t.tenantId || t.id) === id));
  const q = filter.trim().toLowerCase();
  const shown = tenants.filter(t => !q || (t.schoolName || "").toLowerCase().includes(q) || (t.tenantId || "").toLowerCase().includes(q));

  const toggle = id => setSchoolIds(list => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]));

  const problem =
    !name.trim() ? "Give the group a name." :
    schoolIds.length < MIN_SCHOOLS ? `Pick at least ${MIN_SCHOOLS} centres.` :
    schoolIds.length > MAX_SCHOOLS ? `A group can hold up to ${MAX_SCHOOLS} centres.` :
    owners.length < 1 ? "Add at least one owner's email." :
    owners.length > MAX_OWNERS ? `A group can have up to ${MAX_OWNERS} owners.` : "";

  async function save(e) {
    e.preventDefault();
    if (problem) { setError(problem); return; }
    setSaving(true);
    setError("");
    const body = { name: name.trim(), schoolIds, ownerEmails: owners };
    try {
      if (group) await tenantService.centreGroups.update(group.groupId, body);
      else await tenantService.centreGroups.create(body);
      onSaved();
    } catch (err) {
      setError(err.message || "Could not save the group.");
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} style={{ ...S.card, marginBottom: 20, borderColor: "#F5C518" }}>
      <h2 style={{ fontSize: 16, fontWeight: 700, margin: "0 0 16px" }}>{group ? `Edit ${group.name}` : "New centre group"}</h2>
      {error && <div style={S.error} role="alert">{error}</div>}

      <div style={{ marginBottom: 16 }}>
        <label style={S.label} htmlFor="cg-name">Group name</label>
        <input id="cg-name" style={S.input} value={name} maxLength={80} onChange={e => setName(e.target.value)} placeholder="e.g. Little Stars Navi Mumbai" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)", gap: 20 }}>
        <div>
          <label style={S.label}>Centres <span style={{ ...S.muted, fontWeight: 400 }}>({schoolIds.length} picked, at least {MIN_SCHOOLS})</span></label>
          <input style={{ ...S.input, marginBottom: 8 }} value={filter} onChange={e => setFilter(e.target.value)} placeholder="Search preschools…" aria-label="Search preschools" />
          <div style={{ border: "1.5px solid #E7E2D9", borderRadius: 8, maxHeight: 260, overflowY: "auto" }}>
            {missing.map(id => (
              <label key={id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 12px", borderBottom: "1px solid #F5F5F4", color: "#B91C1C", fontSize: 14 }}>
                <input type="checkbox" checked onChange={() => toggle(id)} />
                <span>{id} <span style={{ fontSize: 12 }}>(no longer exists, untick to remove)</span></span>
              </label>
            ))}
            {shown.map(t => {
              const id = t.tenantId || t.id;
              return (
                <label key={id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 12px", borderBottom: "1px solid #F5F5F4", cursor: "pointer", fontSize: 14 }}>
                  <input type="checkbox" checked={chosen.has(id)} onChange={() => toggle(id)} />
                  <span style={{ flex: 1, minWidth: 0 }}>{t.schoolName || id}</span>
                  <span style={{ ...S.muted, fontSize: 12 }}>{id}{t.status && t.status !== "active" ? ` · ${t.status}` : ""}</span>
                </label>
              );
            })}
            {shown.length === 0 && missing.length === 0 && <p style={{ ...S.muted, padding: 12, margin: 0 }}>No preschools match.</p>}
          </div>
        </div>

        <div>
          <label style={S.label} htmlFor="cg-owners">Owner emails <span style={{ ...S.muted, fontWeight: 400 }}>(one per line)</span></label>
          <textarea id="cg-owners" style={{ ...S.input, minHeight: 120, resize: "vertical" }} value={emails}
            onChange={e => setEmails(e.target.value)} placeholder="owner@example.com" />
          <p style={{ ...S.muted, fontSize: 12, margin: "6px 0 0" }}>
            The Google account each owner signs in with. They also need the Centre Owner role at the school they sign in to.
          </p>
          {schoolIds.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div style={{ ...S.muted, marginBottom: 4 }}>Picked</div>
              {schoolIds.map(id => <span key={id} style={S.chip}>{nameOf(id)}</span>)}
            </div>
          )}
        </div>
      </div>

      <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 20 }}>
        <button type="button" style={S.ghost} onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" style={{ ...S.primary, opacity: saving ? 0.6 : 1 }} disabled={saving}>
          {saving ? "Saving…" : group ? "Save changes" : "Create group"}
        </button>
      </div>
    </form>
  );
}
