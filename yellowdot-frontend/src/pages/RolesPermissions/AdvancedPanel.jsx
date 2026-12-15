/**
 * AdvancedPanel — role identity, landing page, access scopes, money.
 *
 * Carries forward the corrections made before this redesign: Center and
 * Class Access read the role's stored value (and say plainly that nothing
 * enforces them yet), and Financial Controls reports what the billing
 * endpoints actually allow instead of four decorative checkboxes.
 */
import { useState, useEffect } from "react";
import { Lock } from "lucide-react";
import { Link } from "react-router-dom";
import roleService from "../../services/roleService";
import academicsService from "../../services/academicsService";
import { ROLE_COLOR_PRESETS } from "../../config/rbacConfig";
import { Card, Button, Input, Select, Badge, SectionHeader } from "../../components/ui";
import { BASE_ROLES, BASE_ROLE_HINT, baseRoleLabel } from "./baseRoles";

const HOME_ROUTES = [
  { value: "/",                     label: "Dashboard" },
  { value: "/child-presence",       label: "Gate Register" },
  { value: "/parent-checkin",       label: "Parent Check-In" },
  { value: "/students",             label: "Students" },
  { value: "/pickup-authorization", label: "Pickup Authorization" },
];

/* ── What this role may do with money ──────────────────────────────── */
function FinancialControls({ roleId }) {
  const [caps, setCaps]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed]   = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);
    roleService.getCapabilities(roleId)
      .then(r => { if (live) setCaps(r.financial || []); })
      .catch(() => { if (live) { setCaps([]); setFailed(true); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [roleId]);

  return (
    <Card padding="16px 18px">
      <SectionHeader title="Financial controls" description="What this role may do with money, read from the endpoints that enforce it." />

      {loading && <p className="yd-rp-mod-desc">Reading…</p>}

      {failed && (
        <p className="yd-rp-mod-desc">
          Couldn’t read this role’s financial access. That is not the same as having none.
        </p>
      )}

      {!loading && !failed && caps.map(cap => (
        <div key={cap.id} className={`yd-rp-cap ${cap.granted ? "" : "is-off"}`} title={`${cap.detail}\n${cap.route}`}>
          <span className={`yd-rp-cap-mark ${cap.granted ? "is-on" : ""}`} aria-hidden="true">
            {cap.granted ? "✓" : ""}
          </span>
          <span className="yd-rp-cap-label">{cap.label}</span>
          <span className="yd-rp-cap-via">{cap.via === "permission" ? "permission" : "role tier"}</span>
        </div>
      ))}

      {!loading && !failed && (
        <p className="yd-rp-mod-desc" style={{ marginTop: "var(--yd-space-3)" }}>
          Not editable here. A “role tier” line is fixed in the billing routes; a
          “permission” line follows its module on the Permissions tab.
        </p>
      )}
    </Card>
  );
}

/* ── Who holds the role ────────────────────────────────────────────── */
// Read from employee records, the same place a person's role is set.
const LOGIN_LABEL = { active: "Can sign in", invitation_sent: "Invited", disabled: "Sign-in off", not_linked: "No login" };

function MembersCard({ roleId }) {
  const [state, setState] = useState({ roleId: null, members: [], failed: false });

  useEffect(() => {
    let live = true;
    roleService.getMembers(roleId)
      .then(r => { if (live) setState({ roleId, members: r?.members || [], failed: false }); })
      .catch(() => { if (live) setState({ roleId, members: [], failed: true }); });
    return () => { live = false; };
  }, [roleId]);

  const loading = state.roleId !== roleId;
  const { members, failed } = state;

  return (
    <Card padding="16px 18px">
      <SectionHeader
        title="People with this role"
        description="Give someone a role on their page under Employees."
      />
      {loading && <p className="yd-rp-mod-desc">Loading…</p>}
      {!loading && failed && <p className="yd-rp-mod-desc">Could not load the people with this role.</p>}
      {!loading && !failed && members.length === 0 && <p className="yd-rp-mod-desc">Nobody has this role yet.</p>}
      {!loading && !failed && members.map(m => (
        <div key={m.staffId} className="yd-rp-stat">
          <span className="yd-rp-stat-label">
            <Link to={`/staff/employees/${encodeURIComponent(m.staffId)}`}>{m.name || m.email || m.staffId}</Link>
            {m.email && m.name ? <span style={{ marginLeft: 6, color: "var(--yd-text-muted)" }}>{m.email}</span> : null}
          </span>
          <span className="yd-rp-stat-value" style={{ fontSize: "var(--yd-font-size-sm)", fontWeight: "normal" }}>
            {LOGIN_LABEL[m.loginStatus] || m.loginStatus}
          </span>
        </div>
      ))}
    </Card>
  );
}

/* ── The tab ───────────────────────────────────────────────────────── */
export default function AdvancedPanel({ role, onUpdate, onDelete }) {
  const [name, setName]   = useState(role.name || "");
  const [classNames, setClassNames] = useState([]);

  const centerAccess = Array.isArray(role.centerAccess) ? role.centerAccess : [];
  const classAccess  = Array.isArray(role.classAccess)  ? role.classAccess  : [];

  useEffect(() => { setName(role.name || ""); }, [role.roleId, role.name]);

  useEffect(() => {
    let live = true;
    academicsService.getClasses()
      .then(list => {
        if (live) setClassNames((list || []).map(c => c.name || c.className || c).filter(Boolean));
      })
      .catch(() => { if (live) setClassNames([]); });
    return () => { live = false; };
  }, []);

  return (
    <div style={{ display: "grid", gap: "var(--yd-space-4)", maxWidth: 720 }}>

      {/* ── Identity ── */}
      <Card padding="16px 18px">
        <SectionHeader title="Role identity" />

        <div className="yd-rp-field" style={{ marginBottom: "var(--yd-space-4)" }}>
          <label className="yd-rp-field-label" htmlFor="yd-rp-name">Name</label>
          {role.isSystem ? (
            <p style={{ margin: 0, display: "flex", alignItems: "center", gap: "var(--yd-space-2)" }}>
              <span style={{ fontSize: "var(--yd-font-size-md)", fontWeight: "var(--yd-weight-semi)", color: "var(--yd-text)" }}>
                {role.name}
              </span>
              <Badge variant="neutral"><Lock size={9} style={{ marginRight: 4 }} />System role</Badge>
            </p>
          ) : (
            <Input
              id="yd-rp-name"
              value={name}
              onChange={e => setName(e.target.value)}
              onBlur={() => { const v = name.trim(); if (v && v !== role.name) onUpdate({ name: v }); }}
            />
          )}
        </div>

        {!role.isSystem && (
          <div className="yd-rp-field" style={{ marginBottom: "var(--yd-space-4)" }}>
            <span className="yd-rp-field-label">Based on</span>
            {role.baseRole ? (
              <p style={{ margin: 0, display: "flex", alignItems: "center", gap: "var(--yd-space-2)" }}>
                <span style={{ color: "var(--yd-text)" }}>{baseRoleLabel(role.baseRole)}</span>
                <Badge variant="neutral"><Lock size={9} style={{ marginRight: 4 }} />Fixed</Badge>
              </p>
            ) : (
              <>
                {/* Roles made before base roles existed: set it once to make the role assignable. */}
                <Select
                  value=""
                  placeholder="Choose a built-in role"
                  options={BASE_ROLES}
                  onChange={e => { if (e.target.value) onUpdate({ baseRole: e.target.value }); }}
                  style={{ maxWidth: 280 }}
                />
                <p className="yd-rp-mod-desc" style={{ marginTop: "var(--yd-space-2)" }}>
                  This role can't be given to anyone until it has a base role. {BASE_ROLE_HINT}
                </p>
              </>
            )}
          </div>
        )}

        <div className="yd-rp-field" style={{ marginBottom: "var(--yd-space-4)" }}>
          <span className="yd-rp-field-label">Colour</span>
          <div className="yd-rp-swatches">
            {ROLE_COLOR_PRESETS.map(c => (
              <button
                key={c.hex}
                type="button"
                className={`yd-rp-swatch ${role.color === c.hex ? "is-on" : ""}`}
                style={{ background: c.hex }}
                aria-label={`Set role colour ${c.label}`}
                disabled={role.isSystem}
                onClick={() => onUpdate({ color: c.hex })}
              />
            ))}
          </div>
        </div>

        <div className="yd-rp-stat">
          <span className="yd-rp-stat-label">Staff assigned</span>
          <span className="yd-rp-stat-value">{role.usersCount || 0}</span>
        </div>
        {role.updatedAt && (
          <div className="yd-rp-stat">
            <span className="yd-rp-stat-label">Last updated</span>
            <span className="yd-rp-stat-value" style={{ fontSize: "var(--yd-font-size-base)" }}>
              {new Date(role.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
            </span>
          </div>
        )}
      </Card>

      <MembersCard roleId={role.roleId} />

      {/* ── Landing page ── */}
      <Card padding="16px 18px">
        <SectionHeader title="Default landing page" description="Where staff land immediately after signing in." />
        <Select
          value={role.homeRoute || "/"}
          options={HOME_ROUTES}
          onChange={e => onUpdate({ homeRoute: e.target.value })}
          style={{ maxWidth: 280 }}
        />
      </Card>

      {/* ── Centre access ── */}
      <Card padding="16px 18px">
        <SectionHeader
          title="Centre access"
          description="Stored on the role, but not yet enforced by the API — every centre is reachable whatever this says."
          actions={<Badge variant="warning">Not enforced</Badge>}
        />
        <p style={{ margin: 0, fontSize: "var(--yd-font-size-base)", color: "var(--yd-text)" }}>
          {centerAccess.length ? "Restricted to specific centres" : "All centres (default)"}
        </p>
        {centerAccess.length > 0 && (
          <div className="yd-rp-chips-row">
            {centerAccess.map(c => <Badge key={c} variant="neutral">{c}</Badge>)}
          </div>
        )}
      </Card>

      {/* ── Class access ── */}
      <Card padding="16px 18px">
        <SectionHeader
          title="Class access"
          description={classAccess.length
            ? "Stored on the role, but not yet enforced by the API."
            : "No restriction stored: every class is reachable."}
          actions={<Badge variant="warning">Not enforced</Badge>}
        />
        <div className="yd-rp-chips-row">
          {classNames.length === 0 && <p className="yd-rp-mod-desc">No classes defined yet.</p>}
          {classNames.map(cls => {
            const allowed = classAccess.length === 0 || classAccess.includes(cls);
            return (
              <Badge key={cls} variant={allowed ? "success" : "neutral"}>
                {allowed ? "✓" : "—"} {cls}
              </Badge>
            );
          })}
        </div>
      </Card>

      {/* ── Money ── */}
      <FinancialControls roleId={role.roleId} />

      {/* ── Danger zone ── */}
      {!role.isSystem && (
        <Card padding="16px 18px">
          <SectionHeader title="Danger zone" description="Deleting a role is permanent. All staff must be reassigned first." />
          <Button variant="danger" size="sm" onClick={onDelete}>Delete this role</Button>
        </Card>
      )}
    </div>
  );
}
