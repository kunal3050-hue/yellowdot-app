/**
 * NewRoleDrawer — create a role, starting blank, from a template, or from
 * an existing role.
 *
 * Same two steps and the same create payload as the slide-in panel it
 * replaces (template permissions → clone permissions → empty), rebuilt on
 * the canonical Drawer so it matches every other panel in the product.
 */
import { useState } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import roleService from "../../services/roleService";
import {
  ROLE_TEMPLATES,
  ROLE_COLOR_PRESETS,
  STAFF_CATEGORIES,
  buildEmptyPermissions,
  normalizePermissions,
} from "../../config/rbacConfig";
import { Drawer, Button, Input, Select, Badge } from "../../components/ui";
import { BASE_ROLES, BASE_ROLE_HINT, defaultBaseFor } from "./baseRoles";

const HOME_ROUTES = [
  { value: "/",                     label: "Dashboard" },
  { value: "/child-presence",       label: "Gate Register" },
  { value: "/parent-checkin",       label: "Parent Check-In" },
  { value: "/students",             label: "Students" },
  { value: "/pickup-authorization", label: "Pickup Authorization" },
];

const BLANK = {
  name: "", description: "", color: ROLE_COLOR_PRESETS[0].hex,
  cloneFrom: "", staffCategory: "", homeRoute: "/", _templatePerms: null, baseRole: "",
};

export default function NewRoleDrawer({ isOpen, roles, onClose, onCreated }) {
  const [step, setStep]     = useState(0);
  const [form, setForm]     = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState("");

  const reset = () => { setStep(0); setForm(BLANK); setError(""); };
  const close = () => { reset(); onClose(); };

  const applyTemplate = t => {
    setForm(f => ({
      ...f,
      name:           t.label,
      description:    t.description,
      color:          t.color,
      staffCategory:  t.category,
      homeRoute:      t.homeRoute,
      _templatePerms: t.permissions,
      baseRole:       BASE_ROLES.some(b => b.value === t.id) ? t.id : "",
    }));
    setStep(1);
  };

  const create = async () => {
    if (!form.name.trim()) { setError("Role name is required."); return; }
    if (!form.baseRole) { setError("Choose which built-in role this is based on."); return; }
    setSaving(true);
    setError("");
    try {
      let permissions = buildEmptyPermissions();
      if (form._templatePerms) {
        permissions = normalizePermissions(form._templatePerms);
      } else if (form.cloneFrom) {
        const src = roles.find(r => r.roleId === form.cloneFrom);
        if (src?.permissions) permissions = normalizePermissions(src.permissions);
      }
      const { role } = await roleService.create({
        name:          form.name.trim(),
        description:   form.description.trim(),
        color:         form.color,
        homeRoute:     form.homeRoute,
        staffCategory: form.staffCategory,
        baseRole:      form.baseRole,
        permissions,
      });
      onCreated(role);
      reset();
    } catch (err) {
      setError(err?.response?.data?.error || "Failed to create role.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={close}
      title={step === 0 ? "New role" : "Role details"}
      width={460}
      footer={step === 1 ? (
        <>
          <Button variant="outline" size="sm" leftIcon={<ArrowLeft size={13} />} onClick={() => setStep(0)}>
            Back
          </Button>
          <Button variant="primary" size="sm" loading={saving} onClick={create}>
            Create role
          </Button>
        </>
      ) : null}
    >
      {step === 0 && (
        <div style={{ display: "grid", gap: "var(--yd-space-2)" }}>
          <button type="button" className="yd-rp-template" onClick={() => setStep(1)}>
            <span style={{ display: "flex", alignItems: "center", gap: "var(--yd-space-2)", fontWeight: "var(--yd-weight-semi)", color: "var(--yd-text)" }}>
              <Plus size={14} /> Start blank
            </span>
            <span className="yd-rp-mod-desc">No permissions granted. Build it up yourself.</span>
          </button>

          <p className="yd-rp-rail-group" style={{ paddingLeft: 0 }}>Start from a template</p>
          {ROLE_TEMPLATES.map(t => (
            <button key={t.id || t.label} type="button" className="yd-rp-template" onClick={() => applyTemplate(t)}>
              <span style={{ display: "flex", alignItems: "center", gap: "var(--yd-space-2)" }}>
                <span className="yd-rp-dot" style={{ background: t.color }} aria-hidden="true" />
                <span style={{ fontWeight: "var(--yd-weight-semi)", color: "var(--yd-text)" }}>{t.label}</span>
              </span>
              <span className="yd-rp-mod-desc">{t.description}</span>
            </button>
          ))}

          {roles.length > 0 && (
            <>
              <p className="yd-rp-rail-group" style={{ paddingLeft: 0 }}>Or copy an existing role</p>
              {roles.map(r => (
                <button
                  key={r.roleId}
                  type="button"
                  className="yd-rp-template"
                  onClick={() => { setForm(f => ({ ...f, cloneFrom: r.roleId, name: `${r.name} (copy)`, color: r.color || f.color, baseRole: defaultBaseFor(r) })); setStep(1); }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: "var(--yd-space-2)" }}>
                    <span className="yd-rp-dot" style={{ background: r.color || "var(--yd-neutral)" }} aria-hidden="true" />
                    <span style={{ fontWeight: "var(--yd-weight-semi)", color: "var(--yd-text)" }}>{r.name}</span>
                  </span>
                  <span className="yd-rp-mod-desc">Copies every permission this role holds.</span>
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {step === 1 && (
        <div style={{ display: "grid", gap: "var(--yd-space-4)" }}>
          {form._templatePerms && <Badge variant="info">Starting from a template</Badge>}
          {form.cloneFrom && !form._templatePerms && <Badge variant="info">Copying an existing role</Badge>}

          <Input
            label="Role name"
            value={form.name}
            error={error}
            autoFocus
            placeholder="e.g. Front Desk Lead"
            onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
          />

          <Select
            label="Based on"
            value={form.baseRole}
            placeholder="Choose a built-in role"
            options={BASE_ROLES}
            hint={BASE_ROLE_HINT}
            onChange={e => setForm(f => ({ ...f, baseRole: e.target.value }))}
          />

          <Input
            label="Description"
            value={form.description}
            placeholder="What is this role for?"
            onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
          />

          <Select
            label="Staff category"
            value={form.staffCategory}
            placeholder="None"
            options={STAFF_CATEGORIES.map(c => ({ value: c.id, label: c.label }))}
            onChange={e => setForm(f => ({ ...f, staffCategory: e.target.value }))}
          />

          <Select
            label="Default landing page"
            value={form.homeRoute}
            options={HOME_ROUTES}
            onChange={e => setForm(f => ({ ...f, homeRoute: e.target.value }))}
          />

          <div className="yd-rp-field">
            <span className="yd-rp-field-label">Colour</span>
            <div className="yd-rp-swatches">
              {ROLE_COLOR_PRESETS.map(c => (
                <button
                  key={c.hex}
                  type="button"
                  className={`yd-rp-swatch ${form.color === c.hex ? "is-on" : ""}`}
                  style={{ background: c.hex }}
                  aria-label={`Use colour ${c.label}`}
                  onClick={() => setForm(f => ({ ...f, color: c.hex }))}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}
