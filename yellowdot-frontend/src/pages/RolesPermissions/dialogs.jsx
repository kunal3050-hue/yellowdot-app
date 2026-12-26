/**
 * Dialogs for the Roles page: the full sidebar preview, and duplicating a
 * role. Both were hand-rolled overlays with their own backdrop, blur and
 * animation; they now use the canonical Modal so focus trapping, escape
 * handling, scroll locking and reduced-motion come from one place.
 */
import { useState, useMemo } from "react";
import roleService from "../../services/roleService";
import { SIDEBAR_GROUPS, accessibleItem } from "../../config/sidebarConfig";
import { deriveRouteKeysFromPermissions } from "../../config/rbacConfig";
import { Modal, Button, Input, Select, Badge } from "../../components/ui";
import { BASE_ROLES, BASE_ROLE_HINT, defaultBaseFor } from "./baseRoles";

/* ── Sidebar preview ───────────────────────────────────────────────── */
export function SidebarPreviewModal({ role, isOpen, onClose }) {
  const routeKeys = useMemo(
    () => new Set(deriveRouteKeysFromPermissions(role.permissions || {})),
    [role.permissions],
  );

  const groups = SIDEBAR_GROUPS.filter(g => !g.devOnly);
  const accessible = groups.reduce(
    (n, g) => n + g.items.filter(i => i.path && accessibleItem(i, key => routeKeys.has(key))).length, 0,
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Sidebar preview — ${role.name}`}
      footer={
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
          <span style={{ fontSize: "var(--yd-font-size-sm)", color: "var(--yd-text-soft)" }}>
            {accessible} pages accessible with the current settings
          </span>
          <Button variant="outline" size="sm" onClick={onClose}>Close</Button>
        </div>
      }
    >
      {groups.map(group => (
        <div key={group.id} style={{ marginBottom: "var(--yd-space-4)" }}>
          <p className="yd-rp-prev-group">{group.label}</p>
          {group.items.filter(i => i.path).map(item => {
            const canAccess = !!accessibleItem(item, key => routeKeys.has(key));
            return (
              <p key={item.id} className={`yd-rp-prev-item ${canAccess ? "" : "is-off"}`}>
                <span className="yd-rp-prev-dot" aria-hidden="true" />
                {item.label}
                {!canAccess && (
                  <span style={{ marginLeft: "auto", fontSize: "var(--yd-font-size-xs)" }}>No access</span>
                )}
              </p>
            );
          })}
        </div>
      ))}
    </Modal>
  );
}

/* ── Duplicate a role ──────────────────────────────────────────────── */
export function CloneModal({ role, isOpen, onClose, onCreated, toast }) {
  const [name, setName]     = useState(`${role.name} (copy)`);
  const [baseRole, setBaseRole] = useState(defaultBaseFor(role));
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState("");

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) { setError("Give the new role a name."); return; }
    if (!baseRole) { setError("Choose which built-in role the copy is based on."); return; }
    setSaving(true);
    setError("");
    try {
      const res = await roleService.create({
        name:        trimmed,
        description: role.description || "",
        color:       role.color,
        homeRoute:   role.homeRoute || "/",
        permissions: role.permissions || {},
        baseRole,
      });
      onCreated(res.role);
      toast.show(`"${trimmed}" created.`);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || "Could not duplicate this role.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Duplicate role"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" loading={saving} onClick={submit}>Create copy</Button>
        </>
      }
    >
      <p style={{ marginTop: 0, fontSize: "var(--yd-font-size-base)", color: "var(--yd-text-soft)" }}>
        The copy starts with every permission <strong>{role.name}</strong> holds right now,
        including unsaved changes on screen. It is created as a custom role.
      </p>
      <Input
        label="New role name"
        value={name}
        error={error}
        autoFocus
        onChange={e => setName(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") submit(); }}
      />
      <div style={{ marginTop: "var(--yd-space-3)" }}>
        <Select
          label="Based on"
          value={baseRole}
          placeholder="Choose a built-in role"
          options={BASE_ROLES}
          hint={BASE_ROLE_HINT}
          onChange={e => setBaseRole(e.target.value)}
        />
      </div>
      <div className="yd-rp-chips-row" style={{ marginTop: "var(--yd-space-3)" }}>
        <Badge variant="neutral">Custom role</Badge>
        <Badge variant="neutral">Permissions copied</Badge>
      </div>
    </Modal>
  );
}

/* ── Confirm a destructive step ────────────────────────────────────── */
/**
 * The page this replaces used window.confirm for archive and delete. A
 * native dialog cannot say what will actually happen, ignores the theme,
 * and is the one piece of UI a design system can never reach.
 */
export function ConfirmModal({ isOpen, title, body, confirmLabel, danger = true, onConfirm, onClose }) {
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try { await onConfirm(); onClose(); }
    finally { setBusy(false); }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant={danger ? "danger" : "primary"} size="sm" loading={busy} onClick={run}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p style={{ margin: 0, fontSize: "var(--yd-font-size-base)", color: "var(--yd-text-soft)" }}>
        {body}
      </p>
    </Modal>
  );
}
