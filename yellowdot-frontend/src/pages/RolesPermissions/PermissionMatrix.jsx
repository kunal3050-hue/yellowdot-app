/**
 * PermissionMatrix — the 95-permission grid, grouped by category.
 *
 * Behaviour is unchanged from the page this replaces: same rbacConfig
 * catalogue, same dependency rules (granting Edit implies View), same
 * per-module and per-category "All" toggles. What changed is that a module
 * is now a row with a real label and description instead of a dense strip,
 * categories collapse, and the search filters modules rather than hiding
 * chips inside them.
 */
import { useState, useMemo } from "react";
import { ChevronDown } from "lucide-react";
import {
  PERMISSION_CATEGORIES,
  ACTIONS,
  applyPermissionDependencies,
  isModuleFullyGranted,
  isCategoryFullyGranted,
  setAllModuleActions,
  setAllCategoryActions,
  getRiskLevel,
  getPermDescription,
} from "../../config/rbacConfig";
import { EmptyState } from "../../components/ui";

/* ── One action chip ───────────────────────────────────────────────── */
function ActionChip({ moduleId, moduleLabel, actionId, checked, disabled, onToggle }) {
  const action = ACTIONS[actionId] || { label: actionId };
  const risk   = getRiskLevel(moduleId, actionId);
  const desc   = getPermDescription(moduleId, actionId);

  return (
    <button
      type="button"
      className={`yd-rp-chip ${checked ? "is-on" : ""}`}
      aria-pressed={checked}
      disabled={disabled}
      aria-label={`${action.label} — ${moduleLabel}`}
      title={desc || `${action.label} ${moduleLabel}`}
      onClick={() => onToggle(moduleId, actionId, !checked)}
    >
      <span className={`yd-rp-risk ${risk}`} aria-hidden="true" />
      {action.label}
    </button>
  );
}

/* ── One module row ────────────────────────────────────────────────── */
function ModuleRow({ module, permissions, onToggle, onToggleAll, readOnly }) {
  const granted = permissions[module.id] || {};
  const allOn   = isModuleFullyGranted(permissions, module.id, module.actions);
  // The catalogue keeps one human sentence per module under its "view"
  // action; the row has always used that as its description.
  const desc    = getPermDescription(module.id, "view");

  return (
    <div className="yd-rp-mod">
      <div className="yd-rp-mod-label">
        <p className="yd-rp-mod-name">{module.label}</p>
        {desc && <p className="yd-rp-mod-desc">{desc}</p>}
      </div>

      <div className="yd-rp-actions">
        {module.actions.map(actionId => (
          <ActionChip
            key={actionId}
            moduleId={module.id}
            moduleLabel={module.label}
            actionId={actionId}
            checked={Boolean(granted[actionId])}
            disabled={readOnly}
            onToggle={onToggle}
          />
        ))}
        {module.actions.length > 1 && (
          <button
            type="button"
            className="yd-rp-chip-all"
            disabled={readOnly}
            onClick={() => onToggleAll(module, !allOn)}
          >
            {allOn ? "None" : "All"}
          </button>
        )}
      </div>
    </div>
  );
}

/* ── One category ──────────────────────────────────────────────────── */
function CategoryGroup({ category, modules, permissions, onToggle, onToggleAll, onToggleCategory, readOnly }) {
  const [open, setOpen] = useState(true);

  const grantedCount = modules.reduce(
    (n, m) => n + m.actions.filter(a => permissions[m.id]?.[a]).length, 0,
  );
  const totalCount = modules.reduce((n, m) => n + m.actions.length, 0);
  const allOn      = isCategoryFullyGranted(permissions, category);

  return (
    <section className="yd-rp-cat">
      <button
        type="button"
        className="yd-rp-cat-head"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <ChevronDown
          size={14}
          style={{ transform: open ? "none" : "rotate(-90deg)", transition: "transform var(--yd-duration-fast) var(--yd-ease)" }}
          aria-hidden="true"
        />
        <span aria-hidden="true">{category.icon}</span>
        <span className="yd-rp-cat-title">{category.label}</span>
        <span className="yd-rp-cat-count">{grantedCount}/{totalCount}</span>
        <span
          role="button"
          tabIndex={readOnly ? -1 : 0}
          className="yd-rp-chip-all"
          onClick={e => { e.stopPropagation(); if (!readOnly) onToggleCategory(category, !allOn); }}
          onKeyDown={e => {
            if (readOnly) return;
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onToggleCategory(category, !allOn); }
          }}
        >
          {allOn ? "Clear all" : "Grant all"}
        </span>
      </button>

      {open && (
        <div className="yd-rp-cat-body">
          {modules.map(m => (
            <ModuleRow
              key={m.id}
              module={m}
              permissions={permissions}
              onToggle={onToggle}
              onToggleAll={onToggleAll}
              readOnly={readOnly}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/* ── The matrix ────────────────────────────────────────────────────── */
export default function PermissionMatrix({ permissions, onChange, readOnly = false, query = "" }) {
  const handleToggle = (moduleId, actionId, value) => {
    const module = PERMISSION_CATEGORIES
      .flatMap(c => c.modules)
      .find(m => m.id === moduleId);
    onChange(applyPermissionDependencies(permissions, moduleId, actionId, value, module?.actions || []));
  };

  const handleToggleAll = (module, value) =>
    onChange(setAllModuleActions(permissions, module.id, module.actions, value));

  const handleToggleCategory = (category, value) =>
    onChange(setAllCategoryActions(permissions, category, value));

  // Search matches a module's name, its description, or its category — so
  // "fees" finds the Billing row even though the word isn't in its label.
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PERMISSION_CATEGORIES
      .map(category => ({
        category,
        modules: category.modules.filter(m =>
          !q ||
          m.label.toLowerCase().includes(q) ||
          (getPermDescription(m.id, "view") || "").toLowerCase().includes(q) ||
          category.label.toLowerCase().includes(q),
        ),
      }))
      .filter(group => group.modules.length > 0);
  }, [query]);

  if (!visible.length) {
    return (
      <EmptyState
        variant="filtered"
        title="No permissions match"
        description={`Nothing in the catalogue matches “${query}”.`}
      />
    );
  }

  return (
    <div>
      {visible.map(({ category, modules }) => (
        <CategoryGroup
          key={category.id}
          category={category}
          modules={modules}
          permissions={permissions}
          onToggle={handleToggle}
          onToggleAll={handleToggleAll}
          onToggleCategory={handleToggleCategory}
          readOnly={readOnly}
        />
      ))}
    </div>
  );
}
