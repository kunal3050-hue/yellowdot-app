/**
 * Families.jsx — every family in the school (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * A family links brothers and sisters to one set of parents. Billing gives
 * the sibling discount only to children linked here.
 *
 * Layout (approved drawing, docs/families-redesign): the counts are the
 * views (Active, With siblings, Fees due, Suggested, Inactive); the list is
 * on the left, and clicking a family opens it on the right while the list
 * stays. A suggestion — children who share a parent phone or email — is one
 * row with two buttons at the top of the list.
 *
 * URL: /families?view=active|siblings|due|suggested|inactive&q=&f=FAMnnn
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, Sparkles, Users } from "lucide-react";
import { PageShell, PageHeader, Avatar, Button, Badge, EmptyState, SearchBar, useToast } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import familyService, { familyError } from "../../services/familyService";
import { getStudents } from "../../services/studentService";
import { ErrorLine } from "../reportCenter/reportKit";
import { inr } from "../reportCenter/reportUtils";
import { UseAComputer } from "./familyKit";
import { surname, muted, ageShort, isoDob } from "./familyFormat";
import FamilyFormModal from "./FamilyFormModal";
import FamilyDetail from "./FamilyDetail";

export default function Families() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <FamiliesDesktop />;
}

const VIEWS = [
  { id: "active", label: "Active" },
  { id: "siblings", label: "With siblings" },
  { id: "due", label: "Fees due" },
  { id: "suggested", label: "Suggested" },
  { id: "inactive", label: "Inactive" },
];

function FamiliesDesktop() {
  const { show } = useToast();
  const [params, setParams] = useSearchParams();
  const view = params.get("view") || "active";
  const q = params.get("q") || "";
  const picked = params.get("f") || "";

  const [families, setFamilies] = useState(null);
  const [kids, setKids] = useState(new Map());        // studentId → { name, dob }
  const [dues, setDues] = useState(null);             // null = not allowed / not loaded
  const [suggestions, setSuggestions] = useState([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [{ families: list }, students, sugg, owed] = await Promise.all([
        familyService.getAll(),
        getStudents().catch(() => []),
        familyService.suggestions().catch(() => []),
        familyService.dues().catch(() => null),
      ]);
      setFamilies(list || []);
      setKids(new Map(students.map(s => [s.studentId || s.Student_ID, { name: s.studentName || s.Student_Name || "", dob: s.dob }])));
      setSuggestions(sugg);
      setDues(owed);
      setError("");
    } catch (err) {
      setError(familyError(err, "Could not load families."));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setParam = useCallback((patch) => setParams(p => {
    const n = new URLSearchParams(p);
    for (const [k, v] of Object.entries(patch)) { if (v) n.set(k, v); else n.delete(k); }
    return n;
  }, { replace: true }), [setParams]);

  const owes = f => dues?.[f.familyId]?.outstanding > 0;
  const inView = useCallback((f, v) => {
    const active = f.active !== false;
    if (v === "inactive") return !active;
    if (!active) return false;
    if (v === "siblings") return f.studentIds.length > 1;
    if (v === "due") return Boolean(dues?.[f.familyId]?.outstanding > 0);
    return true;
  }, [dues]);

  const counts = useMemo(() => {
    const c = { suggested: suggestions.length };
    for (const v of ["active", "siblings", "due", "inactive"]) c[v] = (families || []).filter(f => inView(f, v)).length;
    return c;
  }, [families, suggestions, inView]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (families || [])
      .filter(f => (view === "suggested" ? f.active !== false : inView(f, view)))
      .filter(f => {
        if (!needle) return true;
        const names = f.studentIds.map(id => kids.get(id)?.name || "").join(" ");
        return [f.guardian1Name, f.guardian2Name, f.primaryContact, f.alternateContact, f.email, f.familyCode, names]
          .some(v => String(v || "").toLowerCase().includes(needle));
      })
      .sort((a, b) => surname(a).localeCompare(surname(b)));
  }, [families, view, q, kids, inView]);

  const selected = picked || (view !== "suggested" ? shown[0]?.familyId : "") || "";
  const views = VIEWS.filter(v => (v.id === "due" ? dues !== null : v.id === "suggested" ? suggestions.length > 0 : true));

  function afterSuggestion(msg, familyId) {
    show(msg, "success");
    load();
    if (familyId) setParam({ f: familyId, view: "" });
  }

  return (
    <PageShell
      header={(
        <PageHeader
          title="Families"
          subtitle="Brothers and sisters linked to one set of parents. Linked children get the sibling discount."
          actions={<Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setCreating(true)}>New family</Button>}
        />
      )}
    >
      {error && <ErrorLine error={error} onRetry={load} />}

      <style>{`.fam-views{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:0 0 14px}
        .fam-view{border:0;background:none;padding:7px 13px;border-radius:10px;font:inherit;font-weight:650;font-size:13.5px;color:var(--yd-text-muted);display:inline-flex;gap:7px;align-items:center;cursor:pointer}
        .fam-view:hover{background:var(--yd-bg-sunken)}
        .fam-view i{font-style:normal;opacity:.7}
        .fam-view[aria-pressed="true"]{background:var(--yd-charcoal);color:var(--yd-surface,#fff)}
        .fam-view.sug{color:var(--yd-yellow-dark)}
        .fam-split{display:grid;grid-template-columns:clamp(280px,30%,380px) minmax(0,1fr);border:1px solid var(--yd-border);border-radius:16px;background:var(--yd-surface,#fff);overflow:hidden;min-height:calc(100vh - 230px)}
        .fam-list{border-right:1px solid var(--yd-border);overflow-y:auto;max-height:calc(100vh - 230px)}
        .fam-row{display:flex;gap:12px;align-items:center;padding:12px 16px;border:0;border-bottom:1px solid var(--yd-border);width:100%;background:none;text-align:left;font:inherit;cursor:pointer;color:inherit}
        .fam-row:hover{background:var(--yd-bg-sunken)}
        .fam-row[aria-current="true"]{background:var(--yd-yellow-light);box-shadow:inset 3px 0 var(--yd-yellow)}
        .fam-pane{padding:22px 24px;overflow-y:auto;max-height:calc(100vh - 230px)}`}</style>

      <div className="fam-views">
        {views.map(v => (
          <button
            key={v.id}
            type="button"
            className={`fam-view${v.id === "suggested" ? " sug" : ""}`}
            aria-pressed={view === v.id}
            onClick={() => setParam({ view: v.id === "active" ? "" : v.id, f: "" })}
          >
            {v.id === "suggested" && <Sparkles size={14} aria-hidden />}
            {v.label} {families && <i>{counts[v.id]}</i>}
          </button>
        ))}
        <div style={{ marginLeft: "auto", flex: "0 1 320px", minWidth: 200 }}>
          <SearchBar value={q} onChange={e => setParam({ q: e.target.value })} onClear={() => setParam({ q: "" })} placeholder="Parent, child, phone or family code" />
        </div>
      </div>

      {families === null && !error ? (
        <p style={muted}>Loading families…</p>
      ) : families && (
        <div className="fam-split">
          <div className="fam-list">
            {view === "suggested"
              ? suggestions.map(s => <Suggestion key={s.key} s={s} onDone={afterSuggestion} onDismissed={key => setSuggestions(x => x.filter(y => y.key !== key))} onError={m => show(m, "error")} />)
              : suggestions[0] && !q && (
                <Suggestion
                  key={suggestions[0].key}
                  s={suggestions[0]}
                  more={suggestions.length - 1}
                  onMore={() => setParam({ view: "suggested", f: "" })}
                  onDone={afterSuggestion}
                  onDismissed={key => setSuggestions(x => x.filter(y => y.key !== key))}
                  onError={m => show(m, "error")}
                />
              )}

            {view !== "suggested" && shown.length === 0 && (
              <div style={{ padding: 16 }}>
                <EmptyState
                  title={q ? "No family matches that search" : families.length ? "No families in this view" : "No families yet"}
                  description={q ? "Try a parent's name, a child's name or a phone number." : families.length ? "" : "Create a family to link brothers and sisters, so they get the sibling discount."}
                  action={!q && !families.length ? { label: "New family", onClick: () => setCreating(true) } : undefined}
                />
              </div>
            )}

            {view !== "suggested" && shown.map(f => {
              const ordered = f.studentIds
                .map(id => ({ id, ...(kids.get(id) || { name: id }) }))
                .sort((a, b) => (isoDob(a.dob) || "9999").localeCompare(isoDob(b.dob) || "9999"));
              const due = dues?.[f.familyId];
              return (
                <button key={f.familyId} type="button" className="fam-row" aria-current={selected === f.familyId} onClick={() => setParam({ f: f.familyId })}>
                  <Avatar name={surname(f)} size={38} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "block", fontWeight: 650, color: "var(--yd-charcoal)" }}>{surname(f)} family</span>
                    <span style={{ display: "block", fontSize: 13, color: "var(--yd-text-muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {ordered.length === 0 ? "No children linked" : ordered.map((k, i) => (
                        <span key={k.id}>{i > 0 && " · "}<span style={{ color: "var(--yd-charcoal)" }}>{String(k.name).split(" ")[0]}</span>{ageShort(k.dob) && ` ${ageShort(k.dob)}`}</span>
                      ))}
                    </span>
                  </span>
                  <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                    {f.studentIds.length > 1 && <Badge>{f.studentIds.length} siblings</Badge>}
                    {owes(f) && <Badge variant={due.overdue > 0 ? "danger" : "warn"}>{inr(due.outstanding)} {due.overdue > 0 ? "overdue" : "due"}</Badge>}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="fam-pane">
            {selected ? (
              <FamilyDetail
                key={selected}
                familyId={selected}
                onChanged={load}
                onDeleted={() => { setParam({ f: "" }); load(); }}
              />
            ) : (
              <div style={{ textAlign: "center", padding: "80px 24px", color: "var(--yd-text-muted)" }}>
                <Users size={36} aria-hidden />
                <p style={{ margin: "12px 0 0" }}>
                  {view === "suggested" ? "Create a family from a suggestion, or say it is not a family." : "Choose a family to see its children, fees and papers."}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {creating && (
        <FamilyFormModal
          onClose={() => setCreating(false)}
          onSaved={(id, n) => {
            setCreating(false);
            show(n ? `Family created with ${n} ${n === 1 ? "child" : "children"}.` : "Family created. Add the children next.", "success");
            setParam({ f: id, view: "", q: "" });
            load();
          }}
        />
      )}
    </PageShell>
  );
}

/** "Rishaan & Rishita Yeram" when they share a surname, else the full names. */
function childrenLabel(names) {
  const parts = names.map(n => String(n).trim().split(/\s+/));
  const last = parts.map(p => (p.length > 1 ? p[p.length - 1].toLowerCase() : ""));
  if (parts.length > 1 && last[0] && last.every(l => l === last[0])) {
    const firsts = parts.map(p => p.slice(0, -1).join(" "));
    return `${firsts.slice(0, -1).join(", ")} & ${firsts[firsts.length - 1]} ${parts[0][parts[0].length - 1]}`;
  }
  return names.join(", ");
}

// ── A suggested family: one row, two buttons ────────────────────────────────

function Suggestion({ s, more = 0, onMore, onDone, onDismissed, onError }) {
  const [busy, setBusy] = useState("");
  const guardians = [s.guardians?.guardian1Name, s.guardians?.guardian2Name].filter(Boolean).join(" & ");

  async function apply() {
    setBusy("apply");
    try {
      const res = await familyService.applySuggestion(s.key);
      onDone(s.kind === "join"
        ? `Added ${res.linked} ${res.linked === 1 ? "child" : "children"} to family ${s.familyCode}.`
        : `Family created with ${res.linked} children.`, res.familyId);
    } catch (err) {
      onError(familyError(err, "Could not create the family."));
      setBusy("");
    }
  }
  async function dismiss() {
    setBusy("dismiss");
    try {
      await familyService.dismissSuggestion(s.key);
      onDismissed(s.key);
    } catch (err) {
      onError(familyError(err, "Could not dismiss the suggestion."));
      setBusy("");
    }
  }

  return (
    <div style={{ margin: "12px 12px 4px", padding: "12px 14px", border: "1px dashed var(--yd-yellow-shadow)", background: "var(--yd-yellow-light)", borderRadius: 12 }}>
      <div style={{ display: "flex", gap: 7, alignItems: "center", color: "var(--yd-yellow-dark)", fontWeight: 650, fontSize: 13, marginBottom: 8 }}>
        <Sparkles size={14} aria-hidden />
        <span style={{ flex: 1 }}>
          {s.kind === "join" ? `Belongs in family ${s.familyCode}` : "Looks like one family"} · same {[...new Set(s.sharedBy)].join(" and ")}
        </span>
        {more > 0 && <button type="button" onClick={onMore} style={{ border: 0, background: "none", font: "inherit", fontSize: 12.5, color: "var(--yd-yellow-dark)", textDecoration: "underline", cursor: "pointer", padding: 0 }}>+{more} more</button>}
      </div>
      <div style={{ fontWeight: 650, color: "var(--yd-charcoal)" }}>
        {childrenLabel(s.children.map(c => c.studentName || c.studentId))}
      </div>
      <div style={{ ...muted, fontSize: 12.5, marginBottom: 10 }}>
        {s.kind === "join"
          ? `${s.children.filter(c => !c.inFamily).map(c => c.studentName).join(", ")} not linked yet`
          : guardians || "Parents not filled in"}
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <Button size="sm" variant="primary" loading={busy === "apply"} disabled={Boolean(busy)} onClick={apply}>
          {s.kind === "join" ? "Add to family" : "Create family"}
        </Button>
        <Button size="sm" loading={busy === "dismiss"} disabled={Boolean(busy)} onClick={dismiss} title="Don't suggest these children again">Not a family</Button>
      </div>
    </div>
  );
}
