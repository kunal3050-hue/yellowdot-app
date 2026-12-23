/**
 * Student Enrollment — which class and batch each child is in.
 *
 * Saved on the server (/api/academics/student-allocation). The school's real
 * active children are listed with their class and batch; the centre's leaders
 * move one child or many into a class and, optionally, one of its batches.
 * The server refuses a move that would overfill a batch and records every
 * move, shown as the child's history. Classes are set up on the Classes page,
 * batches on Batches.
 */
import { useState, useMemo, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import studentAllocationService, { enrolError } from "../../services/studentAllocationService";
import { fmt12, PAGE_SIZE } from "./allocationFormat";
import { StatTile, SortIcon, FormField, ConflictWarning, EmptyState, Pagination } from "./AllocationUi";

const NONE = "__none__";
const hours = b => (b.startTime && b.endTime ? `${fmt12(b.startTime)} – ${fmt12(b.endTime)}` : "");
const fillColor = pct => (pct >= 100 ? "#DC2626" : pct >= 85 ? "#D97706" : "#059669");
const when = iso => (iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const place = p => [p.className || "No class", p.batchName].filter(Boolean).join(" · ");

function FillBar({ n, of }) {
  const pct = of ? Math.round((n / of) * 100) : 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <div style={{ flex: 1, height: 6, background: "#F5F3EF", borderRadius: 99, minWidth: 60 }}>
        <div style={{ height: "100%", borderRadius: 99, width: `${Math.min(100, pct)}%`, background: fillColor(pct) }} />
      </div>
      <span style={{ fontSize: 11, color: "#57534E", minWidth: 40, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{n}/{of}</span>
    </div>
  );
}

function Drawer({ title, sub, onClose, children, footer }) {
  return (
    <>
      <div className="yd-drawer-overlay" onClick={onClose} />
      <div className="yd-drawer" role="dialog" aria-label={title} style={{ width: "min(460px, 96vw)" }}>
        <div className="yd-drawer-header">
          <div>
            <h2>{title}</h2>
            {sub && <p style={{ fontSize: 11, color: "#A8A29E", marginTop: 2 }}>{sub}</p>}
          </div>
          <button onClick={onClose} className="btn btn-ghost btn-icon" style={{ width: 30, height: 30 }} aria-label="Close">✕</button>
        </div>
        <div className="yd-drawer-body">{children}</div>
        {footer && <div className="yd-drawer-footer">{footer}</div>}
      </div>
    </>
  );
}

// ── Move one or many children ──────────────────────────────────────────────────
function MoveDrawer({ kids, classes, batches, onClose, onMoved }) {
  const single = kids.length === 1 ? kids[0] : null;
  const shared = kids.every(k => k.classId === kids[0].classId) ? kids[0].classId : "";
  const [classId, setClassId] = useState(classes.some(c => c.id === shared) ? shared : "");
  const [batchId, setBatchId] = useState(single?.batchId || "");
  const [reason, setReason]   = useState("");
  const [error, setError]     = useState("");
  const [saving, setSaving]   = useState(false);

  const options = batches.filter(b => b.classId === classId && b.status === "Active");
  const batch = options.find(b => b.id === batchId);
  const joining = batch ? kids.filter(k => k.batchId !== batch.id).length : 0;
  const over = batch && batch.children + joining > batch.capacity;

  const submit = async e => {
    e.preventDefault();
    if (!classId) { setError("Choose a class."); return; }
    setSaving(true); setError("");
    try {
      const r = await studentAllocationService.move({ studentIds: kids.map(k => k.id), classId, batchId, reason });
      onMoved(r.moved);
    } catch (err) {
      setError(enrolError(err, "Could not move the children."));
      setSaving(false);
    }
  };

  return (
    <Drawer
      title={single ? `Move ${single.name}` : `Move ${kids.length} children`}
      sub={single ? `Now: ${place(single)}` : "Each child keeps a record of the move."}
      onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">Cancel</button>
        <button form="move-form" type="submit" className="btn btn-primary btn-sm" disabled={saving || !classId}>
          {saving ? "Moving…" : "Move"}
        </button>
      </>}>
      <form id="move-form" onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <FormField label="Class" required>
          <select className="yd-input" value={classId} aria-label="Class"
            onChange={e => { setClassId(e.target.value); setBatchId(""); setError(""); }}>
            <option value="">Choose a class…</option>
            {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </FormField>
        <FormField label="Batch">
          <select className="yd-input" value={batchId} aria-label="Batch" disabled={!classId}
            onChange={e => { setBatchId(e.target.value); setError(""); }}>
            <option value="">{classId && !options.length ? "This class has no batches" : "No batch"}</option>
            {options.map(b => (
              <option key={b.id} value={b.id}>
                {b.name}{hours(b) ? ` · ${hours(b)}` : ""} · {b.children}/{b.capacity}
              </option>
            ))}
          </select>
        </FormField>
        {over && (
          <ConflictWarning message={`${batch.name} holds ${batch.capacity} and has ${batch.children}: room for ${Math.max(0, batch.capacity - batch.children)} more, not ${joining}.`} />
        )}
        <FormField label="Reason">
          <input className="yd-input" value={reason} maxLength={200} onChange={e => setReason(e.target.value)}
            placeholder="e.g. Moved up a year, parent asked for mornings" />
        </FormField>
        {error && <p role="alert" style={{ fontSize: 12, color: "#B91C1C", background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 8, padding: "8px 10px", margin: 0 }}>{error}</p>}
      </form>
    </Drawer>
  );
}

// ── One child's moves ──────────────────────────────────────────────────────────
function HistoryDrawer({ kid, onClose }) {
  const [moves, setMoves] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    studentAllocationService.history(kid.id)
      .then(r => setMoves(r.moves || []))
      .catch(err => setError(enrolError(err, "Could not load the history.")));
  }, [kid.id]);
  return (
    <Drawer title={kid.name} sub={`Now: ${place(kid)}`} onClose={onClose}>
      {error && <p role="alert" style={{ fontSize: 12, color: "#B91C1C" }}>{error}</p>}
      {!moves && !error && <p style={{ fontSize: 13, color: "#A8A29E" }}>Loading…</p>}
      {moves && moves.length === 0 && <p style={{ fontSize: 13, color: "#A8A29E" }}>No moves recorded yet.</p>}
      {moves && moves.map(m => (
        <div key={m.id} style={{ padding: "10px 0", borderBottom: "1px solid #F5F3EF" }}>
          <div style={{ fontSize: 13, color: "#1C1917" }}>
            {place(m.from)} <span style={{ color: "#A8A29E" }}>→</span> <strong>{place(m.to)}</strong>
          </div>
          <div style={{ fontSize: 11, color: "#A8A29E", marginTop: 2 }}>
            {when(m.movedAt)}{m.movedByName ? ` · ${m.movedByName}` : ""}
          </div>
          {m.reason && <div style={{ fontSize: 12, color: "#57534E", marginTop: 4 }}>{m.reason}</div>}
        </div>
      ))}
    </Drawer>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
export default function AcademicsStudentAllocation() {
  const [data, setData]           = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [notice, setNotice]       = useState("");
  const [search, setSearch]       = useState("");
  const [filterClass, setFilterClass] = useState("");
  const [filterBatch, setFilterBatch] = useState("");
  const [sort, setSort]           = useState({ col: "name", dir: "asc" });
  const [page, setPage]           = useState(1);
  const [selected, setSelected]   = useState(() => new Set());
  const [moving, setMoving]       = useState(null);   // children being moved
  const [historyOf, setHistoryOf] = useState(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try { setData(await studentAllocationService.load()); }
    catch (err) { setLoadError(enrolError(err, "")); }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    load();
  }, [load]);

  const children = useMemo(() => data?.children || [], [data]);
  const classes  = useMemo(() => data?.classes || [], [data]);
  const batches  = useMemo(() => data?.batches || [], [data]);
  const canEdit  = !!data?.canEdit;

  const noClass  = children.filter(c => !c.classId).length;
  const inBatch  = children.filter(c => c.batchId).length;
  const fullBatches = batches.filter(b => b.status === "Active" && b.capacity && b.children >= b.capacity);

  const filtered = useMemo(() => {
    let r = children;
    if (search) { const q = search.toLowerCase(); r = r.filter(c => c.name.toLowerCase().includes(q)); }
    if (filterClass === NONE) r = r.filter(c => !c.classId);
    else if (filterClass) r = r.filter(c => c.classId === filterClass);
    if (filterBatch === NONE) r = r.filter(c => !c.batchId);
    else if (filterBatch) r = r.filter(c => c.batchId === filterBatch);
    return [...r].sort((a, b) => {
      const v1 = String(a[sort.col] || ""), v2 = String(b[sort.col] || "");
      return sort.dir === "asc" ? v1.localeCompare(v2) : v2.localeCompare(v1);
    });
  }, [children, search, filterClass, filterBatch, sort]);
  const slice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const chosen = children.filter(c => selected.has(c.id));
  const allOnPage = slice.length > 0 && slice.every(c => selected.has(c.id));

  const handleSort = col => { setSort(s => ({ col, dir: s.col === col && s.dir === "asc" ? "desc" : "asc" })); setPage(1); };
  const toggle = id => setSelected(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const togglePage = () => setSelected(s => {
    const n = new Set(s);
    slice.forEach(c => (allOnPage ? n.delete(c.id) : n.add(c.id)));
    return n;
  });

  const handleMoved = async moved => {
    setMoving(null);
    setSelected(new Set());
    setNotice(moved ? `${moved} ${moved === 1 ? "child" : "children"} moved.` : "Already there: nothing changed.");
    await load();
  };

  const batchFilterOptions = batches.filter(b => !filterClass || filterClass === NONE || b.classId === filterClass);

  return (
    <div style={{ padding: "32px 24px", maxWidth: 1100, margin: "0 auto" }}>
      <div className="yd-page-heading" style={{ marginBottom: 28 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "#1C1917", letterSpacing: "-0.02em", margin: 0 }}>
          Student Enrollment
        </h1>
        <p style={{ fontSize: 13, color: "#A8A29E", margin: "4px 0 0" }}>
          Which class and batch each child is in. Classes are set up on <Link to="/academics/classes">Classes</Link>,
          batches on <Link to="/academics/batches">Batches</Link>.
        </p>
      </div>

      {loadError !== null && (
        <div className="yd-card" role="alert" style={{ padding: "18px 20px", marginBottom: 24, display: "flex",
          justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 13, color: "#B91C1C" }}>Could not load children. {loadError}</span>
          <button type="button" className="btn btn-soft btn-sm" onClick={load}>Retry</button>
        </div>
      )}
      {!data && loadError === null && <div style={{ fontSize: 13, color: "#A8A29E", padding: "24px 0" }}>Loading children…</div>}

      {data && (
        <>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 24 }}>
            <StatTile label="Children" value={children.length} sub="Active children of the school" />
            <StatTile label="In a Batch" value={`${inBatch}/${children.length}`} sub="Children with a batch" accent="#2563EB" />
            <StatTile label="Without a Class" value={noClass}
              sub={noClass ? "Their class is not set up on Classes" : "Every child is in a class"}
              accent={noClass ? "#D97706" : "#A8A29E"} />
            <StatTile label="Full Batches" value={fullBatches.length}
              sub={fullBatches.length ? fullBatches.map(b => `${b.className} ${b.name}`).join(", ") : "Every batch has room"}
              accent={fullBatches.length ? "#DC2626" : "#A8A29E"} />
          </div>

          {classes.length === 0 && (
            <div style={{ marginBottom: 16 }}>
              <ConflictWarning message="No classes are set up yet. Set them up on Classes first; children can then be moved into them here." />
            </div>
          )}
          {notice && (
            <div role="status" style={{ marginBottom: 16, fontSize: 13, color: "#15803D", background: "#F0FDF4", border: "1px solid #BBF7D0", borderRadius: 8, padding: "8px 12px" }}>
              {notice}
            </div>
          )}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
            <input className="yd-input" placeholder="Search children…" value={search} aria-label="Search children"
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ flex: "1 1 200px", minWidth: 180 }} />
            <select className="yd-input" style={{ flex: "0 1 170px" }} value={filterClass} aria-label="Filter by class"
              onChange={e => { setFilterClass(e.target.value); setFilterBatch(""); setPage(1); }}>
              <option value="">All Classes</option>
              {classes.map(c => <option key={c.id} value={c.id}>{c.name} ({c.students})</option>)}
              <option value={NONE}>Without a class</option>
            </select>
            <select className="yd-input" style={{ flex: "0 1 190px" }} value={filterBatch} aria-label="Filter by batch"
              onChange={e => { setFilterBatch(e.target.value); setPage(1); }}>
              <option value="">All Batches</option>
              {batchFilterOptions.map(b => <option key={b.id} value={b.id}>{b.className} · {b.name}</option>)}
              <option value={NONE}>Without a batch</option>
            </select>
            {canEdit && chosen.length > 0 && (
              <button type="button" className="btn btn-primary btn-sm" style={{ marginLeft: "auto" }}
                disabled={chosen.length > (data.maxMove || 300)}
                onClick={() => setMoving(chosen)}>
                Move {chosen.length} {chosen.length === 1 ? "child" : "children"}
              </button>
            )}
          </div>

          <div className="yd-card" style={{ overflow: "hidden" }}>
            <div className="yd-table-wrap">
              <table className="yd-table">
                <thead>
                  <tr>
                    {canEdit && (
                      <th style={{ width: 36 }}>
                        <input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Select every child on this page" />
                      </th>
                    )}
                    {[{ key: "name", label: "Child" }, { key: "className", label: "Class" }, { key: "batchName", label: "Batch" }].map(col => (
                      <th key={col.key} style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }} onClick={() => handleSort(col.key)}>
                        {col.label}<SortIcon active={sort.col === col.key} dir={sort.dir} />
                      </th>
                    ))}
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {slice.length === 0
                    ? <EmptyState message={children.length ? "Try adjusting your search or filters." : "The school has no active children yet."} />
                    : slice.map(c => (
                      <tr key={c.id}>
                        {canEdit && (
                          <td><input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} aria-label={`Select ${c.name}`} /></td>
                        )}
                        <td style={{ fontWeight: 600 }}>{c.name || "Unnamed child"}</td>
                        <td>
                          {c.classId
                            ? <span style={{ fontSize: 11, fontWeight: 600, background: "#EEF2FF", color: "#3730A3", padding: "2px 8px", borderRadius: 6 }}>{c.className}</span>
                            : <span style={{ fontSize: 12, color: "#D97706" }}>{c.className ? `${c.className} (not set up)` : "No class"}</span>}
                        </td>
                        <td style={{ fontSize: 12, color: c.batchName ? "#57534E" : "#A8A29E" }}>{c.batchName || "—"}</td>
                        <td>
                          <div style={{ display: "flex", gap: 6 }}>
                            {canEdit && <button type="button" className="btn btn-soft btn-xs" disabled={!classes.length} onClick={() => setMoving([c])}>Move</button>}
                            <button type="button" className="btn btn-ghost btn-xs" onClick={() => setHistoryOf(c)}>History</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} total={filtered.length} perPage={PAGE_SIZE} onChange={setPage} />
          </div>

          <div className="yd-card" style={{ marginTop: 24, padding: "20px 22px" }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#1C1917", marginBottom: 14 }}>Batch Fill</div>
            {batches.length === 0 && <div style={{ fontSize: 12, color: "#A8A29E" }}>No batches yet. Add them on Batches.</div>}
            {batches.map(b => (
              <div key={b.id} style={{ display: "grid", gridTemplateColumns: "minmax(140px, 1fr) minmax(120px, 1fr) 2fr", gap: 12, alignItems: "center", padding: "8px 0", borderBottom: "1px solid #F5F3EF", fontSize: 12 }}>
                <span style={{ fontWeight: 600, color: "#1C1917" }}>{b.className} · {b.name}{b.status !== "Active" && <span style={{ color: "#A8A29E", fontWeight: 400 }}> (inactive)</span>}</span>
                <span style={{ color: "#78716C" }}>{hours(b)}</span>
                <FillBar n={b.children} of={b.capacity} />
              </div>
            ))}
          </div>
        </>
      )}

      {moving && (
        <MoveDrawer kids={moving} classes={classes} batches={batches}
          onClose={() => setMoving(null)} onMoved={handleMoved} />
      )}
      {historyOf && <HistoryDrawer kid={historyOf} onClose={() => setHistoryOf(null)} />}
    </div>
  );
}
