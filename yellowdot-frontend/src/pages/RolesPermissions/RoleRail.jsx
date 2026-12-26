/**
 * RoleRail — every role, always visible, on the left.
 *
 * The page this replaces hid the role list inside a dropdown in the header,
 * so comparing two roles meant opening a menu each time and you could never
 * see how many roles existed. A rail costs 264px and answers both.
 */
import { useMemo, useState } from "react";
import { Lock, Search } from "lucide-react";
import { Input } from "../../components/ui";
import { countGrantedPermissions, normalizePermissions } from "../../config/rbacConfig";

function RoleButton({ role, active, dirty, onSelect }) {
  // Counted against the catalogue, exactly as the inspector counts it — a
  // raw count of the stored document includes flags for modules that no
  // longer exist, so the rail and the inspector would disagree.
  const { granted } = countGrantedPermissions(normalizePermissions(role.permissions));

  return (
    <button
      type="button"
      className={`yd-rp-role ${active ? "is-active" : ""} ${role.isActive === false ? "is-inactive" : ""}`}
      aria-current={active ? "true" : undefined}
      onClick={() => onSelect(role.roleId)}
    >
      <span className="yd-rp-dot" style={{ background: role.color || "var(--yd-neutral)" }} aria-hidden="true" />
      <span style={{ minWidth: 0, flex: 1 }}>
        <span className="yd-rp-role-name">{role.name}</span>
        <span className="yd-rp-role-code" title="Role ID">{role.roleId}</span>
        <span className="yd-rp-role-meta" style={{ display: "block" }}>
          {granted} {granted === 1 ? "permission" : "permissions"}
          {role.usersCount ? ` · ${role.usersCount} staff` : ""}
        </span>
      </span>
      {dirty
        ? <span className="yd-rp-role-dirty">Unsaved</span>
        : role.isSystem && <Lock size={11} aria-label="System role" style={{ color: "var(--yd-text-muted)", flexShrink: 0 }} />}
    </button>
  );
}

export default function RoleRail({ roles, selectedId, dirtyRoleId, onSelect }) {
  const [query, setQuery] = useState("");

  const { system, custom } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = roles.filter(r =>
      !q || r.name?.toLowerCase().includes(q) || r.roleId?.toLowerCase().includes(q) || r.description?.toLowerCase().includes(q));
    return {
      system: match.filter(r => r.isSystem),
      custom: match.filter(r => !r.isSystem),
    };
  }, [roles, query]);

  return (
    <nav className="yd-rp-rail" aria-label="Roles">
      <Input
        value={query}
        placeholder="Search roles…"
        leftIcon={<Search size={13} />}
        aria-label="Search roles"
        onChange={e => setQuery(e.target.value)}
      />

      <div className="yd-rp-rail-scroll">
        {system.length > 0 && <p className="yd-rp-rail-group">System</p>}
        {system.map(r => (
          <RoleButton key={r.roleId} role={r} active={r.roleId === selectedId} dirty={r.roleId === dirtyRoleId} onSelect={onSelect} />
        ))}

        {custom.length > 0 && <p className="yd-rp-rail-group">Custom</p>}
        {custom.map(r => (
          <RoleButton key={r.roleId} role={r} active={r.roleId === selectedId} dirty={r.roleId === dirtyRoleId} onSelect={onSelect} />
        ))}

        {system.length === 0 && custom.length === 0 && (
          <p className="yd-rp-mod-desc" style={{ padding: "var(--yd-space-3)" }}>
            No roles match “{query}”.
          </p>
        )}
      </div>
    </nav>
  );
}
