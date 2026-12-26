/**
 * RoleInspector — the right-hand rail on the Permissions tab.
 *
 * Shows what the role adds up to: how much of the catalogue it holds, and
 * which sidebar entries that buys. Same numbers as before, now read from
 * the live (unsaved) permission state so the preview moves as you edit.
 */
import { countGrantedPermissions, deriveRouteKeysFromPermissions } from "../../config/rbacConfig";
import { SIDEBAR_GROUPS, accessibleItem } from "../../config/sidebarConfig";
import { Card, Button } from "../../components/ui";

export default function RoleInspector({ role, permissions, onPreview }) {
  const { granted, total } = countGrantedPermissions(permissions);
  const routeKeys = deriveRouteKeysFromPermissions(permissions);
  const allowed   = new Set(routeKeys);

  // Same rule the real sidebar uses: an item with no routeKey is always
  // shown, and dev-only groups never appear in a preview.
  const groups = SIDEBAR_GROUPS
    .filter(group => !group.devOnly)
    .map(group => ({
      label: group.label,
      items: (group.items || [])
        .filter(item => item.path)
        .map(item => ({
          label:   item.label,
          visible: !!accessibleItem(item, key => allowed.has("*") || allowed.has(key)),
        })),
    }))
    .filter(g => g.items.length);

  const visibleCount = groups.reduce((n, g) => n + g.items.filter(i => i.visible).length, 0);
  const hiddenCount  = groups.reduce((n, g) => n + g.items.filter(i => !i.visible).length, 0);

  return (
    <aside className="yd-rp-inspect" aria-label="Role summary">
      <Card padding="16px 18px">
        <div className="yd-rp-stat">
          <span className="yd-rp-stat-label">Permissions</span>
          <span className="yd-rp-stat-value">{granted}/{total}</span>
        </div>
        <div className="yd-rp-stat">
          <span className="yd-rp-stat-label">Pages visible</span>
          <span className="yd-rp-stat-value">{visibleCount}</span>
        </div>
        <div className="yd-rp-stat">
          <span className="yd-rp-stat-label">Pages hidden</span>
          <span className="yd-rp-stat-value">{hiddenCount}</span>
        </div>
        <div className="yd-rp-stat">
          <span className="yd-rp-stat-label">Staff assigned</span>
          <span className="yd-rp-stat-value">{role.usersCount || 0}</span>
        </div>
      </Card>

      <Card padding="16px 18px">
        <p style={{
          margin: 0, fontSize: "var(--yd-font-size-sm)",
          fontWeight: "var(--yd-weight-semi)", color: "var(--yd-text)",
        }}>
          Sidebar this role sees
        </p>

        <div style={{ maxHeight: 300, overflowY: "auto", marginTop: "var(--yd-space-2)" }}>
          {groups.map(group => (
            <div key={group.label}>
              <p className="yd-rp-prev-group">{group.label}</p>
              {group.items.map(item => (
                <p key={item.label} className={`yd-rp-prev-item ${item.visible ? "" : "is-off"}`}>
                  <span className="yd-rp-prev-dot" aria-hidden="true" />
                  {item.label}
                </p>
              ))}
            </div>
          ))}
        </div>

        <Button variant="outline" size="sm" block onClick={onPreview} style={{ marginTop: "var(--yd-space-3)" }}>
          Full preview
        </Button>
      </Card>
    </aside>
  );
}
