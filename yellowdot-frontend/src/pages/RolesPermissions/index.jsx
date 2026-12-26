/**
 * Roles & Permissions — Phase 2 UI transformation
 * ─────────────────────────────────────────────────────────────────────────
 * Rebuilt against KUE_BOXS_LAYOUT_STANDARD.md and Design System v2.
 *
 * What changed (presentation only — §20: no business logic, API contract,
 * or permission behaviour changes as part of a redesign):
 *
 *   • PageShell / PageHeader / KpiRow replace a hand-rolled header strip.
 *   • Design tokens replace a private warm-ivory palette, so the page now
 *     matches the rest of the staff app and inherits dark mode for free.
 *   • The role switcher, previously a dropdown in the middle of the header,
 *     is a persistent left rail: every role visible, searchable, grouped
 *     system vs custom.
 *   • Canonical Modal / Drawer / EmptyState / Skeleton / Badge / Button
 *     replace six bespoke overlays and blank-state divs.
 *   • The floating glass save island is a sticky save bar in the content
 *     column — it no longer covers the last row of the matrix.
 *
 * Unchanged: every roleService call, the rbacConfig catalogue, dependency
 * rules, dirty-state handling, and what each tab does.
 */
import { useState, useEffect, useMemo, useCallback } from "react";
import { Plus, Search, Eye, Copy, Archive } from "lucide-react";
import roleService from "../../services/roleService";
import {
  normalizePermissions,
  countGrantedPermissions,
} from "../../config/rbacConfig";
import {
  PageShell, PageHeader, Tabs, Button, Input, EmptyState, Skeleton,
} from "../../components/ui";
import { KpiRow, KpiCard } from "../../components/ui/Charts";
import RoleRail from "./RoleRail";
import PermissionMatrix from "./PermissionMatrix";
import RoleInspector from "./RoleInspector";
import AdvancedPanel from "./AdvancedPanel";
import ActivityPanel from "./ActivityPanel";
import NewRoleDrawer from "./NewRoleDrawer";
import { SidebarPreviewModal, CloneModal, ConfirmModal } from "./dialogs";
import "./rolesPermissions.css";

/* ── Minimal toast (the app mounts no ToastProvider) ───────────────── */
function useToast() {
  const [list, setList] = useState([]);
  const show = useCallback((message, type = "ok") => {
    const id = Date.now() + Math.random();
    setList(l => [...l, { id, message, type }]);
    setTimeout(() => setList(l => l.filter(t => t.id !== id)), 3200);
  }, []);
  return { list, show };
}

function Toasts({ list }) {
  if (!list.length) return null;
  return (
    <div className="yd-rp-toasts" role="status" aria-live="polite">
      {list.map(t => (
        <div key={t.id} className={`yd-rp-toast ${t.type === "err" ? "is-err" : ""}`}>{t.message}</div>
      ))}
    </div>
  );
}

/* ── The workspace for one role ────────────────────────────────────── */
function RoleWorkspace({ role, permissions, setPermissions, changedModules, changedCount, onRoleChange, toast }) {
  const [tab, setTab]                 = useState("permissions");
  const [query, setQuery]             = useState("");
  const [saving, setSaving]           = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showClone, setShowClone]     = useState(false);
  const [confirm, setConfirm]         = useState(null);   // "archive" | "delete"

  const isDirty = changedCount > 0;

  const save = async () => {
    setSaving(true);
    try {
      await roleService.updatePermissions(role.roleId, permissions);
      onRoleChange({ ...role, permissions });
      toast.show("Permissions saved.");
    } catch (err) {
      toast.show(err?.response?.data?.error || "Failed to save permissions.", "err");
    } finally {
      setSaving(false);
    }
  };

  const updateMeta = async updates => {
    try {
      await roleService.update(role.roleId, updates);
      onRoleChange({ ...role, ...updates });
    } catch (err) {
      toast.show(err?.response?.data?.error || "Failed to update role.", "err");
    }
  };

  const remove = async () => {
    try {
      await roleService.remove(role.roleId);
      onRoleChange(null);
      toast.show(`"${role.name}" deleted.`);
    } catch (err) {
      toast.show(err?.response?.data?.error || "Cannot delete role.", "err");
    }
  };

  const archive = async () => {
    await updateMeta({ isActive: false });
    toast.show(`"${role.name}" archived.`);
  };

  return (
    <div className="yd-rp-work">
      <div className="yd-rp-workbar">
        <Tabs
          tabs={[
            { id: "permissions", label: "Permissions" },
            { id: "advanced",    label: "Advanced" },
            { id: "activity",    label: "Activity" },
          ]}
          activeTab={tab}
          onChange={setTab}
        />
        <div className="yd-rp-workbar-actions">
          <Button variant="ghost" size="sm" leftIcon={<Eye size={13} />} onClick={() => setShowPreview(true)}>
            Preview
          </Button>
          <Button variant="ghost" size="sm" leftIcon={<Copy size={13} />} onClick={() => setShowClone(true)}>
            Duplicate
          </Button>
          {!role.isSystem && role.isActive !== false && (
            <Button variant="ghost" size="sm" leftIcon={<Archive size={13} />} onClick={() => setConfirm("archive")}>
              Archive
            </Button>
          )}
        </div>
      </div>

      {tab === "permissions" && (
        <div className="yd-rp-split">
          <div className={isDirty ? "yd-rp-matrix has-savebar" : "yd-rp-matrix"} style={{ minWidth: 0 }}>
            <Input
              value={query}
              placeholder="Filter permissions…"
              leftIcon={<Search size={13} />}
              aria-label="Filter permissions"
              onChange={e => setQuery(e.target.value)}
              style={{ marginBottom: "var(--yd-space-3)" }}
            />

            <PermissionMatrix
              permissions={permissions}
              onChange={setPermissions}
              query={query}
              changedModules={changedModules}
            />

            {isDirty && (
              <div className="yd-rp-savebar" role="region" aria-label="Unsaved changes">
                <span className="yd-rp-savebar-text">
                  <strong>{changedCount}</strong>{" "}
                  {changedCount === 1 ? "permission changed" : "permissions changed"}, not saved yet.
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => setPermissions(normalizePermissions(role.permissions))}
                >
                  Discard
                </Button>
                <Button variant="primary" size="sm" loading={saving} onClick={save}>
                  Save changes
                </Button>
              </div>
            )}
          </div>

          <RoleInspector role={role} permissions={permissions} onPreview={() => setShowPreview(true)} />
        </div>
      )}

      {tab === "advanced" && (
        <AdvancedPanel role={role} onUpdate={updateMeta} onDelete={() => setConfirm("delete")} />
      )}

      {tab === "activity" && <ActivityPanel roleId={role.roleId} />}

      <SidebarPreviewModal
        role={{ ...role, permissions }}
        isOpen={showPreview}
        onClose={() => setShowPreview(false)}
      />
      <ConfirmModal
        isOpen={confirm === "archive"}
        title="Archive this role?"
        body={`"${role.name}" will be hidden from role selection. Staff already assigned to it keep their access until they are moved.`}
        confirmLabel="Archive role"
        danger={false}
        onConfirm={archive}
        onClose={() => setConfirm(null)}
      />
      <ConfirmModal
        isOpen={confirm === "delete"}
        title="Delete this role?"
        body={`"${role.name}" will be deleted permanently. This cannot be undone, and it will fail if any staff member is still assigned to it.`}
        confirmLabel="Delete role"
        onConfirm={remove}
        onClose={() => setConfirm(null)}
      />
      <CloneModal
        role={{ ...role, permissions }}
        isOpen={showClone}
        onClose={() => setShowClone(false)}
        onCreated={created => onRoleChange({ _cloned: created })}
        toast={toast}
      />
    </div>
  );
}

/* ── Page ──────────────────────────────────────────────────────────── */
export default function RolesPermissions() {
  const [roles, setRoles]           = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading]       = useState(true);
  const [failed, setFailed]         = useState(false);
  const [showNew, setShowNew]       = useState(false);
  const toast = useToast();

  const load = useCallback(() => {
    setLoading(true);
    setFailed(false);
    roleService.getAll()
      .then(r => {
        const list = r.roles || [];
        setRoles(list);
        setSelectedId(prev => prev || list[0]?.roleId || null);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  const selected = useMemo(
    () => roles.find(r => r.roleId === selectedId) || null,
    [roles, selectedId],
  );

  /* The permission draft lives here rather than in the workspace, so the
     rail can mark the role you are editing. It carries its own roleId: a
     draft for another role simply does not apply, which is how switching
     roles resets the editor without an effect. */
  const [draft, setDraft] = useState(null);

  const permissions = useMemo(
    () => (draft && draft.roleId === selectedId
      ? draft.permissions
      : normalizePermissions(selected?.permissions)),
    [draft, selectedId, selected?.permissions],
  );

  const setPermissions = useCallback(
    next => setDraft({ roleId: selectedId, permissions: next }),
    [selectedId],
  );

  /* What is pending, module by module. The page saves in one go, so it has
     to say plainly what has changed — a switch that looks live while
     nothing has been written would be the dishonest version of this UI. */
  const { changedModules, changedCount } = useMemo(() => {
    const saved = normalizePermissions(selected?.permissions);
    const mods  = new Set();
    let count   = 0;
    for (const moduleId of new Set([...Object.keys(saved), ...Object.keys(permissions)])) {
      const before = saved[moduleId] || {};
      const after  = permissions[moduleId] || {};
      for (const action of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (Boolean(before[action]) !== Boolean(after[action])) {
          mods.add(moduleId);
          count++;
        }
      }
    }
    return { changedModules: mods, changedCount: count };
  }, [permissions, selected?.permissions]);

  const dirtyRoleId = changedCount > 0 ? selectedId : null;

  const handleRoleChange = useCallback(updated => {
    if (!updated) {
      setRoles(prev => {
        const next = prev.filter(r => r.roleId !== selectedId);
        setSelectedId(next[0]?.roleId || null);
        return next;
      });
      return;
    }
    if (updated._cloned) {
      setRoles(prev => [...prev, updated._cloned]);
      setSelectedId(updated._cloned.roleId);
      return;
    }
    setRoles(prev => prev.map(r => (r.roleId === updated.roleId ? { ...r, ...updated } : r)));
  }, [selectedId]);

  const handleCreated = useCallback(role => {
    setRoles(prev => [...prev, role]);
    setSelectedId(role.roleId);
    setShowNew(false);
    toast.show(`"${role.name}" created.`);
  }, [toast]);

  // KPIs describe the whole collection, not the selected role — the number
  // that matters on arrival is how much access exists across the school.
  const kpis = useMemo(() => {
    const totals = roles.reduce((acc, r) => {
      const { granted, total } = countGrantedPermissions(normalizePermissions(r.permissions));
      acc.granted += granted;
      acc.total   += total;
      acc.staff   += r.usersCount || 0;
      return acc;
    }, { granted: 0, total: 0, staff: 0 });
    return {
      roles:  roles.length,
      custom: roles.filter(r => !r.isSystem).length,
      staff:  totals.staff,
      granted: totals.granted,
      total:   totals.total,
    };
  }, [roles]);

  return (
    <>
      <PageShell
        header={
          <PageHeader
            title="Roles & Permissions"
            subtitle={
              loading ? "Loading roles…"
              : `${kpis.roles} ${kpis.roles === 1 ? "role" : "roles"} · ${kpis.custom} custom`
            }
            breadcrumbs={[{ label: "People" }, { label: "Roles & Permissions" }]}
            primaryAction={{ label: "New Role", icon: <Plus size={14} />, onClick: () => setShowNew(true) }}
            onRefresh={load}
          />
        }
        kpis={
          <KpiRow>
            <KpiCard label="Roles" value={kpis.roles} loading={loading} />
            <KpiCard label="Custom roles" value={kpis.custom} loading={loading} />
            <KpiCard label="Staff assigned" value={kpis.staff} loading={loading} />
            <KpiCard
              label="Permissions granted"
              value={loading ? "" : `${kpis.granted}/${kpis.total}`}
              loading={loading}
              comparison="across every role"
            />
          </KpiRow>
        }
      >
        {loading ? (
          <div className="yd-rp">
            <div className="yd-rp-rail">
              <Skeleton height={32} />
              {[0, 1, 2, 3, 4, 5].map(i => (
                <div key={i} style={{ marginTop: 8 }}><Skeleton height={44} /></div>
              ))}
            </div>
            <div style={{ display: "grid", gap: 12 }}>
              <Skeleton height={36} width="40%" />
              {[0, 1, 2, 3].map(i => <Skeleton key={i} height={120} />)}
            </div>
          </div>
        ) : failed ? (
          <EmptyState
            variant="error"
            title="Couldn’t load roles"
            description="The role list could not be fetched. Nothing has changed."
            action={<Button variant="outline" size="sm" onClick={load}>Try again</Button>}
          />
        ) : roles.length === 0 ? (
          <EmptyState
            variant="first-time"
            title="No roles yet"
            description="A role decides what a staff member can see and do. Create the first one to get started."
            action={<Button variant="primary" leftIcon={<Plus size={14} />} onClick={() => setShowNew(true)}>New Role</Button>}
          />
        ) : (
          <div className="yd-rp">
            <RoleRail
              roles={roles}
              selectedId={selectedId}
              dirtyRoleId={dirtyRoleId}
              onSelect={setSelectedId}
            />
            {selected ? (
              <RoleWorkspace
                key={selected.roleId}
                role={selected}
                permissions={permissions}
                setPermissions={setPermissions}
                changedModules={changedModules}
                changedCount={changedCount}
                onRoleChange={handleRoleChange}
                toast={toast}
              />
            ) : (
              <EmptyState
                title="Pick a role"
                description="Choose a role on the left to see what it can do."
              />
            )}
          </div>
        )}
      </PageShell>

      <NewRoleDrawer
        isOpen={showNew}
        roles={roles}
        onClose={() => setShowNew(false)}
        onCreated={handleCreated}
      />

      <Toasts list={toast.list} />
    </>
  );
}
