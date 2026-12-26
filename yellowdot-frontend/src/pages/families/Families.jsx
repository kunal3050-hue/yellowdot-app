/**
 * Families.jsx — every family in the school (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * A family links brothers and sisters to one set of parents. Billing gives
 * the sibling discount only to children linked here, so the page leads with
 * "Suggested families": children who share a parent phone or email and are
 * not yet linked, each one click to create (or join) the family.
 *
 * URL: /families?status=active|inactive|all&q=
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Sparkles, X } from "lucide-react";
import { PageShell, PageHeader, Button, Badge, EmptyState, SearchBar, Tabs, useToast } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import familyService, { familyError } from "../../services/familyService";
import { getStudents } from "../../services/studentService";
import { ErrorLine } from "../reportCenter/reportKit";
import { th, td } from "../reportCenter/reportUtils";
import { UseAComputer } from "./familyKit";
import { familyName, muted, sectionCard, sectionTitle } from "./familyFormat";
import FamilyFormModal from "./FamilyFormModal";

export default function Families() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <FamiliesDesktop />;
}

const STATUS_TABS = [
  { id: "active", label: "Active" },
  { id: "inactive", label: "Inactive" },
  { id: "all", label: "All" },
];

function FamiliesDesktop() {
  const navigate = useNavigate();
  const { show } = useToast();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") || "active";
  const q = params.get("q") || "";

  const [families, setFamilies] = useState(null);
  const [names, setNames] = useState(new Map());
  const [suggestions, setSuggestions] = useState([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [{ families: list }, students, sugg] = await Promise.all([
        familyService.getAll(),
        getStudents().catch(() => []),
        familyService.suggestions().catch(() => []),
      ]);
      setFamilies(list || []);
      setNames(new Map(students.map(s => [s.studentId || s.Student_ID, s.studentName || s.Student_Name || ""])));
      setSuggestions(sugg);
      setError("");
    } catch (err) {
      setError(familyError(err, "Could not load families."));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setParam = (k, v) => setParams(p => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (families || []).filter(f => {
      if (status === "active" && f.active === false) return false;
      if (status === "inactive" && f.active !== false) return false;
      if (!needle) return true;
      const kids = f.studentIds.map(id => names.get(id) || "").join(" ");
      return [f.guardian1Name, f.guardian2Name, f.primaryContact, f.alternateContact, f.email, f.familyCode, kids]
        .some(v => String(v || "").toLowerCase().includes(needle));
    });
  }, [families, status, q, names]);

  const counts = useMemo(() => ({
    active: (families || []).filter(f => f.active !== false).length,
    inactive: (families || []).filter(f => f.active === false).length,
    all: (families || []).length,
  }), [families]);

  return (
    <PageShell
      header={(
        <PageHeader
          title="Families"
          subtitle="Brothers and sisters linked to one set of parents. Linked children get the sibling discount on their bills."
          actions={<Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setCreating(true)}>New family</Button>}
        />
      )}
    >
      {error && <ErrorLine error={error} onRetry={load} />}

      <Suggestions
        items={suggestions}
        onDone={(msg, familyId) => { show(msg, "success"); load(); if (familyId) navigate(`/families/${familyId}`); }}
        onDismissed={key => setSuggestions(s => s.filter(x => x.key !== key))}
        onError={msg => show(msg, "error")}
      />

      <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", margin: "8px 0 12px" }}>
        <Tabs
          variant="pill"
          tabs={STATUS_TABS.map(t => ({ ...t, count: families ? counts[t.id] : undefined }))}
          activeTab={status}
          onChange={id => setParam("status", id === "active" ? "" : id)}
        />
        <div style={{ flex: "1 1 280px", maxWidth: 420 }}>
          <SearchBar value={q} onChange={e => setParam("q", e.target.value)} onClear={() => setParam("q", "")} placeholder="Search parent, child, phone or family code" />
        </div>
      </div>

      {families === null && !error ? (
        <p style={muted}>Loading families…</p>
      ) : families && shown.length === 0 ? (
        <EmptyState
          title={q ? "No family matches that search" : families.length ? "No families here" : "No families yet"}
          description={q ? "Try a parent's name, a child's name or a phone number." : "Create a family, or accept a suggestion above, to link brothers and sisters."}
          action={!q && !families.length ? { label: "New family", onClick: () => setCreating(true) } : undefined}
        />
      ) : families && (
        <div style={{ ...sectionCard, padding: 0, overflow: "hidden" }}>
          <table className="yd-table" style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead style={{ textAlign: "left", color: "var(--yd-text-muted)", fontSize: 12 }}>
              <tr>
                <th style={th}>Family</th>
                <th style={th}>Children</th>
                <th style={th}>Phone</th>
                <th style={th}>Code</th>
                <th style={th} />
              </tr>
            </thead>
            <tbody>
              {shown.map(f => (
                <tr
                  key={f.familyId}
                  onClick={() => navigate(`/families/${f.familyId}`)}
                  onKeyDown={e => { if (e.key === "Enter") navigate(`/families/${f.familyId}`); }}
                  tabIndex={0}
                  style={{ borderTop: "1px solid var(--yd-border)", cursor: "pointer" }}
                >
                  <td style={td}>
                    <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{familyName(f)}</div>
                    {f.guardian1Name && f.guardian2Name && <div style={muted}>{f.guardian2Name}</div>}
                  </td>
                  <td style={td}>
                    {f.studentIds.length === 0
                      ? <span style={muted}>No children linked</span>
                      : f.studentIds.map(id => names.get(id) || id).join(", ")}
                  </td>
                  <td style={td}>{f.primaryContact || "—"}</td>
                  <td style={{ ...td, fontFamily: "monospace", fontSize: 13, color: "var(--yd-text-muted)" }}>{f.familyCode}</td>
                  <td style={{ ...td, textAlign: "right" }}>
                    {f.active === false && <Badge>Inactive</Badge>}
                    {f.studentIds.length > 1 && <Badge variant="yellow">{f.studentIds.length} siblings</Badge>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ ...muted, padding: "10px 12px", borderTop: "1px solid var(--yd-border)" }}>
            Showing {shown.length} of {families.length} {families.length === 1 ? "family" : "families"}
          </div>
        </div>
      )}

      {creating && (
        <FamilyFormModal
          onClose={() => setCreating(false)}
          onSaved={id => { setCreating(false); show("Family created. Now link the children.", "success"); navigate(`/families/${id}`); }}
        />
      )}
    </PageShell>
  );
}

// ── Suggested families ──────────────────────────────────────────────────────

function Suggestions({ items, onDone, onDismissed, onError }) {
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  const visible = open ? items : items.slice(0, 3);

  async function apply(s) {
    setBusy(s.key);
    try {
      const res = await familyService.applySuggestion(s.key);
      onDone(s.kind === "join"
        ? `Added ${res.linked} ${res.linked === 1 ? "child" : "children"} to family ${s.familyCode}.`
        : `Family created with ${res.linked} children.`, s.kind === "new" ? res.familyId : "");
    } catch (err) {
      onError(familyError(err, "Could not create the family."));
    } finally {
      setBusy("");
    }
  }
  async function dismiss(s) {
    setBusy(s.key);
    try {
      await familyService.dismissSuggestion(s.key);
      onDismissed(s.key);
    } catch (err) {
      onError(familyError(err, "Could not dismiss the suggestion."));
    } finally {
      setBusy("");
    }
  }

  return (
    <section style={{ ...sectionCard, background: "var(--yd-yellow-light)", borderColor: "var(--yd-yellow-shadow)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <Sparkles size={16} aria-hidden style={{ color: "var(--yd-yellow-dark)" }} />
        <h2 style={sectionTitle}>Suggested families ({items.length})</h2>
      </div>
      <p style={{ ...muted, margin: "0 0 12px" }}>These children share a parent's phone number or email. Check they are really brothers and sisters before linking.</p>
      <div style={{ display: "grid", gap: 8 }}>
        {visible.map(s => (
          <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 12, background: "var(--yd-surface, #fff)", border: "1px solid var(--yd-border)", borderRadius: 10, padding: "10px 12px" }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>
                {s.children.map(c => c.studentName || c.studentId).join(", ")}
              </div>
              <div style={muted}>
                {s.kind === "join"
                  ? `Join family ${s.familyCode}: ${s.children.filter(c => !c.inFamily).map(c => c.studentName).join(", ")} not linked yet`
                  : [s.guardians.guardian1Name, s.guardians.guardian2Name].filter(Boolean).join(" & ") || "New family"}
                {" · same "}{[...new Set(s.sharedBy)].join(" and ")}
              </div>
            </div>
            <Button size="sm" variant="primary" loading={busy === s.key} disabled={Boolean(busy)} onClick={() => apply(s)}>
              {s.kind === "join" ? "Add to family" : "Create family"}
            </Button>
            <Button size="sm" variant="ghost" icon aria-label="Not a family" title="Not a family — don't suggest again" disabled={Boolean(busy)} onClick={() => dismiss(s)}>
              <X size={16} />
            </Button>
          </div>
        ))}
      </div>
      {items.length > 3 && (
        <Button size="sm" variant="ghost" onClick={() => setOpen(o => !o)} style={{ marginTop: 8 }}>
          {open ? "Show fewer" : `Show all ${items.length}`}
        </Button>
      )}
    </section>
  );
}
