/**
 * Teacher Allocation — which staff member teaches each class.
 *
 * Saved on the server (/api/academics/teacher-allocations). A class is the
 * class name the school's students carry ("Daycare", "Playgroup", "LKG"…),
 * so an allocation links a teacher to real children: Parent Chat alerts the
 * teachers of a child's class. The server is the authority on conflicts; the
 * checks here only warn early.
 */
import { useState, useMemo, useEffect, useCallback } from "react";
import { Navigate, useSearchParams, Link } from "react-router-dom";
import teacherAllocationService, { allocationError } from "../../services/teacherAllocationService";
import { staffRoleLabel } from "../../utils/chatFormat";
import { timesOverlap, fmt12, fmtDate, PAGE_SIZE } from "./allocationFormat";
import {
  StatTile, StatusBadge, SortIcon, FormField, InfoRow, ConflictWarning,
  ConfirmDialog, EmptyState, Pagination,
} from "./AllocationUi";

const sameClass = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const hours = a => (a.startTime && a.endTime ? `${fmt12(a.startTime)} – ${fmt12(a.endTime)}` : "Not set");

/** Why this teacher+class would be refused, judged from what the page has loaded. */
function conflictFor(form, allocs, selfId, teachers) {
  if (!form.userId || !form.className.trim()) return null;
  const name = teachers.find(t => t.userId === form.userId)?.name || "This teacher";
  const mine = allocs.filter(a => a.userId === form.userId && a.id !== selfId);
  const dup = mine.find(a => sameClass(a.className, form.className));
  if (dup) return `${name} is already allocated to ${dup.className}. Edit that allocation instead.`;
  if (form.status === "Active" && form.startTime && form.endTime) {
    const clash = mine.find(a => a.status === "Active" && a.startTime && a.endTime &&
      timesOverlap(form.startTime, form.endTime, a.startTime, a.endTime));
    if (clash) return `${name} already teaches ${clash.className} from ${fmt12(clash.startTime)} to ${fmt12(clash.endTime)}.`;
  }
  return null;
}

// ── Drawer: view, edit or add one allocation ───────────────────────────────────
function TeacherDrawer({ drawer, allocs, teachers, classes, onClose, onSaved, onRemove }) {
  const { alloc, mode: initMode } = drawer;
  const [mode, setMode] = useState(initMode);
  const [form, setForm] = useState(alloc
    ? { userId: alloc.userId, className: alloc.className, startTime: alloc.startTime, endTime: alloc.endTime,
        effectiveDate: alloc.effectiveDate, notes: alloc.notes, status: alloc.status }
    : { userId: "", className: "", startTime: "", endTime: "",
        effectiveDate: new Date().toISOString().slice(0, 10), notes: "", status: "Active" });
  const [errors, setErrors]   = useState({});
  const [refused, setRefused] = useState(null);
  const [saving, setSaving]   = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const isView = mode === "view", isEdit = mode === "edit", isAdd = mode === "add";
  const conflict = conflictFor(form, allocs, alloc?.id, teachers);
  // The person may have left since; keep them selectable so the form still shows who it is.
  const teacherChoices = alloc && !teachers.some(t => t.userId === alloc.userId)
    ? [...teachers, { userId: alloc.userId, name: `${alloc.teacherName} (no longer active)`, role: alloc.teacherRole }]
    : teachers;
  const studentsIn = name => classes.find(c => sameClass(c.name, name))?.students ?? 0;

  function set(key, val) {
    setForm(f => ({ ...f, [key]: val }));
    setRefused(null);
    if (errors[key]) setErrors(e => ({ ...e, [key]: null }));
  }

  function validate() {
    const e = {};
    if (!form.userId) e.userId = "Required";
    if (!form.className.trim()) e.className = "Required";
    if (!!form.startTime !== !!form.endTime) e.endTime = "Give both times, or neither";
    else if (form.startTime && form.endTime <= form.startTime) e.endTime = "Must be after the start time";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function handleSave() {
    if (!validate() || conflict || saving) return;
    setSaving(true);
    try {
      const payload = { ...form, className: form.className.trim() };
      const { allocation } = alloc
        ? await teacherAllocationService.update(alloc.id, payload)
        : await teacherAllocationService.create(payload);
      onSaved(allocation);
    } catch (err) {
      setRefused(allocationError(err));
      setSaving(false);
    }
  }

  const theirClasses = alloc ? allocs.filter(a => a.userId === alloc.userId) : [];

  return (
    <>
      <div className="yd-drawer-overlay" onClick={onClose} />
      <div className="yd-drawer" style={{ width: 420 }} role="dialog" aria-label={isAdd ? "Assign teacher" : "Teacher allocation"}>
        <div className="yd-drawer-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: "#1C1917" }}>
              {isView ? alloc.teacherName : isEdit ? "Edit Allocation" : "Assign Teacher"}
            </div>
            {isView && <div style={{ fontSize: 12, color: "#A8A29E", marginTop: 2 }}>{staffRoleLabel(alloc.teacherRole)} · {alloc.className}</div>}
          </div>
          <button type="button" className="btn btn-ghost btn-xs" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 20 20" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8}>
              <path d="M4 4l12 12M16 4L4 16"/>
            </svg>
          </button>
        </div>

        <div className="yd-drawer-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {isView ? (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <StatusBadge status={alloc.status} />
                <span style={{ display: "inline-flex", alignItems: "center", padding: "2px 10px",
                  borderRadius: 99, fontSize: 11, fontWeight: 600, background: "#EEF2FF", color: "#3730A3" }}>
                  {alloc.className}
                </span>
              </div>
              <div className="yd-card" style={{ padding: "16px 18px" }}>
                <InfoRow label="Teacher"        value={alloc.teacherName} />
                <InfoRow label="Role"           value={staffRoleLabel(alloc.teacherRole)} />
                <InfoRow label="Class"          value={`${alloc.className} (${studentsIn(alloc.className)} children)`} />
                <InfoRow label="Hours"          value={hours(alloc)} />
                <InfoRow label="Effective from" value={fmtDate(alloc.effectiveDate)} />
                {alloc.notes && <InfoRow label="Notes" value={alloc.notes} />}
              </div>
              {theirClasses.length > 1 && (
                <div className="yd-card" style={{ padding: "16px 18px" }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#A8A29E", textTransform: "uppercase",
                    letterSpacing: "0.06em", marginBottom: 10 }}>
                    All their classes ({theirClasses.length})
                  </div>
                  {theirClasses.map(b => (
                    <div key={b.id} style={{ display: "flex", justifyContent: "space-between",
                      padding: "6px 0", borderBottom: "1px solid #F5F3EF", fontSize: 12 }}>
                      <span style={{ color: "#57534E", fontWeight: 500 }}>{b.className}{b.status !== "Active" ? " (inactive)" : ""}</span>
                      <span style={{ color: "#A8A29E" }}>{hours(b)}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              {(refused || conflict) && <ConflictWarning message={refused || conflict} />}
              <FormField label="Teacher" required error={errors.userId}>
                <select className="yd-input" value={form.userId} onChange={e => set("userId", e.target.value)}>
                  <option value="">Select a staff member</option>
                  {teacherChoices.map(t => <option key={t.userId} value={t.userId}>{t.name} · {staffRoleLabel(t.role)}</option>)}
                </select>
              </FormField>
              <FormField label="Class" required error={errors.className}>
                <input className="yd-input" list="ta-classes" value={form.className} maxLength={60}
                  onChange={e => set("className", e.target.value)} placeholder="Choose or type a class" />
                <datalist id="ta-classes">
                  {classes.map(c => <option key={c.name} value={c.name}>{c.students} children</option>)}
                </datalist>
                {form.className.trim() && !classes.some(c => sameClass(c.name, form.className)) && (
                  <span style={{ fontSize: 11, color: "#A8A29E" }}>
                    No child is in “{form.className.trim()}” yet. It must match the class on the children’s profiles.
                  </span>
                )}
              </FormField>
              <div style={{ display: "flex", gap: 12 }}>
                <div style={{ flex: 1 }}>
                  <FormField label="Start time">
                    <input type="time" className="yd-input" value={form.startTime} onChange={e => set("startTime", e.target.value)} />
                  </FormField>
                </div>
                <div style={{ flex: 1 }}>
                  <FormField label="End time" error={errors.endTime}>
                    <input type="time" className="yd-input" value={form.endTime} onChange={e => set("endTime", e.target.value)} />
                  </FormField>
                </div>
              </div>
              <FormField label="Effective from">
                <input type="date" className="yd-input" value={form.effectiveDate}
                  onChange={e => set("effectiveDate", e.target.value)} />
              </FormField>
              <FormField label="Status">
                <select className="yd-input" value={form.status} onChange={e => set("status", e.target.value)}>
                  <option>Active</option>
                  <option>Inactive</option>
                </select>
              </FormField>
              <FormField label="Notes">
                <textarea className="yd-input" rows={3} value={form.notes} maxLength={300}
                  onChange={e => set("notes", e.target.value)}
                  placeholder="Optional notes…" style={{ resize: "vertical" }} />
              </FormField>
            </>
          )}
        </div>

        <div className="yd-drawer-footer" style={{ justifyContent: isAdd ? "flex-end" : "space-between" }}>
          {!isAdd && (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirmRemove(true)} disabled={saving}>Remove</button>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            {isView ? (
              <>
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setMode("edit")}>Edit</button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-ghost btn-sm" disabled={saving}
                  onClick={() => (isEdit ? setMode("view") : onClose())}>Cancel</button>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleSave} disabled={!!conflict || saving}>
                  {saving ? "Saving…" : isEdit ? "Save Changes" : "Assign Teacher"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      {confirmRemove && (
        <ConfirmDialog
          title="Remove Allocation"
          message={`Remove ${alloc?.teacherName} from ${alloc?.className}?`}
          onConfirm={() => { setConfirmRemove(false); onRemove(alloc); }}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function AcademicsTeacherAllocation() {
  const [searchParams] = useSearchParams();
  const [data, setData]       = useState(null);     // { allocations, teachers, classes }
  const [loadError, setLoadError] = useState(null);
  const [notice, setNotice]   = useState(null);     // failure of a remove from the table
  const [search, setSearch]           = useState("");
  const [filterClass, setFilterClass] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [sort, setSort]       = useState({ col: "className", dir: "asc" });
  const [page, setPage]       = useState(1);
  const [drawer, setDrawer]   = useState(null);
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try { setData(await teacherAllocationService.load()); }
    catch (err) { setLoadError(allocationError(err)); }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    load();
  }, [load]);

  const allocs   = useMemo(() => data?.allocations || [], [data]);
  const teachers = useMemo(() => data?.teachers || [], [data]);
  const classes  = useMemo(() => data?.classes || [], [data]);

  const active = allocs.filter(a => a.status === "Active");
  const coverage = classes.map(c => ({ ...c, teachers: active.filter(a => sameClass(a.className, c.name)) }));
  const uncovered = coverage.filter(c => c.students > 0 && c.teachers.length === 0);
  const allocatedTeachers = new Set(active.map(a => a.userId)).size;

  const filtered = useMemo(() => {
    let r = allocs;
    if (search) {
      const q = search.toLowerCase();
      r = r.filter(a => a.teacherName.toLowerCase().includes(q) || a.className.toLowerCase().includes(q));
    }
    if (filterClass)  r = r.filter(a => sameClass(a.className, filterClass));
    if (filterStatus) r = r.filter(a => a.status === filterStatus);
    return [...r].sort((a, b) => {
      const v1 = String(a[sort.col] || ""), v2 = String(b[sort.col] || "");
      return sort.dir === "asc" ? v1.localeCompare(v2) : v2.localeCompare(v1);
    });
  }, [allocs, search, filterClass, filterStatus, sort]);
  const slice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleSort = col => { setSort(s => ({ col, dir: s.col === col && s.dir === "asc" ? "desc" : "asc" })); setPage(1); };

  const handleSaved = saved => {
    setData(d => ({ ...d, allocations: d.allocations.some(a => a.id === saved.id)
      ? d.allocations.map(a => (a.id === saved.id ? saved : a))
      : [...d.allocations, saved] }));
    setDrawer(null);
    load(); // class list can change when a new class name is first allocated
  };

  const handleRemove = async alloc => {
    setNotice(null);
    setDrawer(null); // closed first, so a failure shows on the page rather than behind the drawer
    try {
      await teacherAllocationService.remove(alloc.id);
      setData(d => ({ ...d, allocations: d.allocations.filter(a => a.id !== alloc.id) }));
    } catch (err) {
      setNotice(allocationError(err));
    }
  };

  // Old links to the combined page's classroom tab.
  if (searchParams.get("tab") === "classrooms") return <Navigate to="/academics/classroom-allocation" replace />;

  const maxLoad = Math.max(1, ...teachers.map(t => active.filter(a => a.userId === t.userId).length));

  return (
    <div style={{ padding: "32px 24px", maxWidth: 1100, margin: "0 auto" }}>
      <div className="yd-page-heading" style={{ marginBottom: 28 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "#1C1917", letterSpacing: "-0.02em", margin: 0 }}>
          Teacher Allocation
        </h1>
        <p style={{ fontSize: 13, color: "#A8A29E", margin: "4px 0 0" }}>
          Choose who teaches each class. A parent’s chat message alerts their child’s class teachers.
          Rooms are on <Link to="/academics/classroom-allocation">Classroom Allocation</Link>.
        </p>
      </div>

      {loadError && (
        <div className="yd-card" role="alert" style={{ padding: "18px 20px", marginBottom: 24, display: "flex",
          justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 13, color: "#B91C1C" }}>Could not load allocations. {loadError}</span>
          <button type="button" className="btn btn-soft btn-sm" onClick={load}>Retry</button>
        </div>
      )}
      {!data && !loadError && <div style={{ fontSize: 13, color: "#A8A29E", padding: "24px 0" }}>Loading allocations…</div>}

      {data && (
        <>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 24 }}>
            <StatTile label="Active Allocations" value={active.length} sub="Teacher and class pairs" />
            <StatTile label="Teachers Allocated" value={`${allocatedTeachers}/${teachers.length}`}
              sub="Active staff with a class" accent="#2563EB" />
            <StatTile label="Classes Covered" value={`${coverage.length - uncovered.length}/${coverage.length}`}
              sub="Classes with an active teacher" accent="#059669" />
            <StatTile label="Without a Teacher" value={uncovered.length}
              sub={uncovered.length ? uncovered.map(c => c.name).join(", ") : "Every class is covered"}
              accent={uncovered.length ? "#D97706" : "#A8A29E"} />
          </div>

          {notice && <div style={{ marginBottom: 16 }}><ConflictWarning message={notice} /></div>}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
            <div style={{ position: "relative", flex: "1 1 200px", minWidth: 180 }}>
              <svg style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
                viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="#A8A29E" strokeWidth={2}>
                <circle cx="9" cy="9" r="6"/><path d="m15 15-3.5-3.5"/>
              </svg>
              <input className="yd-input" placeholder="Search teachers or classes…" value={search}
                aria-label="Search allocations"
                onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
            </div>
            <select className="yd-input" style={{ flex: "0 1 160px" }} value={filterClass} aria-label="Filter by class"
              onChange={e => { setFilterClass(e.target.value); setPage(1); }}>
              <option value="">All Classes</option>
              {classes.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            <select className="yd-input" style={{ flex: "0 1 130px" }} value={filterStatus} aria-label="Filter by status"
              onChange={e => { setFilterStatus(e.target.value); setPage(1); }}>
              <option value="">All Status</option>
              <option>Active</option>
              <option>Inactive</option>
            </select>
            <button type="button" className="btn btn-primary btn-sm" style={{ marginLeft: "auto" }}
              onClick={() => setDrawer({ alloc: null, mode: "add" })}>
              + Assign Teacher
            </button>
          </div>

          <div className="yd-card" style={{ overflow: "hidden" }}>
            <div className="yd-table-wrap">
              <table className="yd-table">
                <thead>
                  <tr>
                    {[
                      { key: "teacherName",   label: "Teacher" },
                      { key: "className",     label: "Class" },
                      { key: "startTime",     label: "Hours" },
                      { key: "effectiveDate", label: "From" },
                      { key: "status",        label: "Status" },
                    ].map(col => (
                      <th key={col.key} style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                        onClick={() => handleSort(col.key)}>
                        {col.label}<SortIcon active={sort.col === col.key} dir={sort.dir} />
                      </th>
                    ))}
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {slice.length === 0
                    ? <EmptyState message={allocs.length ? "Try adjusting your search or filters." : "Assign a teacher to a class to get started."} />
                    : slice.map(a => (
                      <tr key={a.id} style={{ cursor: "pointer" }} onClick={() => setDrawer({ alloc: a, mode: "view" })}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{a.teacherName}</div>
                          <div style={{ fontSize: 11, color: "#A8A29E" }}>{staffRoleLabel(a.teacherRole)}</div>
                        </td>
                        <td>
                          <span style={{ fontSize: 11, fontWeight: 600, background: "#EEF2FF",
                            color: "#3730A3", padding: "2px 8px", borderRadius: 6 }}>{a.className}</span>
                        </td>
                        <td style={{ fontSize: 12, color: "#57534E", whiteSpace: "nowrap" }}>{hours(a)}</td>
                        <td style={{ fontSize: 12, color: "#78716C", whiteSpace: "nowrap" }}>{fmtDate(a.effectiveDate)}</td>
                        <td><StatusBadge status={a.status} /></td>
                        <td onClick={e => e.stopPropagation()}>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button type="button" className="btn btn-soft btn-xs" onClick={() => setDrawer({ alloc: a, mode: "edit" })}>Edit</button>
                            <button type="button" className="btn btn-ghost btn-xs" onClick={() => setConfirm(a)}>Remove</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} total={filtered.length} perPage={PAGE_SIZE} onChange={setPage} />
          </div>

          <div style={{ display: "flex", gap: 16, marginTop: 24, flexWrap: "wrap" }}>
            <div className="yd-card" style={{ flex: 1, minWidth: 260, padding: "20px 22px" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#1C1917", marginBottom: 14 }}>Class Coverage</div>
              {coverage.length === 0 && <div style={{ fontSize: 12, color: "#A8A29E" }}>No classes yet: none of the children has a class on their profile.</div>}
              {coverage.map(c => (
                <div key={c.name} style={{ display: "flex", justifyContent: "space-between", gap: 12,
                  padding: "8px 0", borderBottom: "1px solid #F5F3EF", fontSize: 12 }}>
                  <span style={{ color: "#1C1917", fontWeight: 600 }}>
                    {c.name} <span style={{ color: "#A8A29E", fontWeight: 400 }}>· {c.students} children</span>
                  </span>
                  <span style={{ color: c.teachers.length ? "#57534E" : "#D97706", textAlign: "right" }}>
                    {c.teachers.length ? c.teachers.map(t => t.teacherName).join(", ") : "No teacher: chat alerts go to all staff"}
                  </span>
                </div>
              ))}
            </div>

            <div className="yd-card" style={{ flex: 1, minWidth: 260, padding: "20px 22px" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#1C1917", marginBottom: 14 }}>Teacher Workload</div>
              {teachers.map(t => {
                const count = active.filter(a => a.userId === t.userId).length;
                return (
                  <div key={t.userId} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <span style={{ fontSize: 12, color: "#57534E", flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.name}</span>
                    <div style={{ flex: 2, height: 6, background: "#F5F3EF", borderRadius: 99 }}>
                      <div style={{ height: "100%", borderRadius: 99, width: `${(count / maxLoad) * 100}%`, background: "#2563EB" }} />
                    </div>
                    <span style={{ fontSize: 11, color: "#A8A29E", minWidth: 16, textAlign: "right" }}>{count}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {drawer && (
        <TeacherDrawer
          key={drawer.alloc?.id || "new"}
          drawer={drawer} allocs={allocs} teachers={teachers} classes={classes}
          onClose={() => setDrawer(null)}
          onSaved={handleSaved}
          onRemove={handleRemove}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title="Remove Allocation"
          message={`Remove ${confirm.teacherName} from ${confirm.className}?`}
          onConfirm={() => { handleRemove(confirm); setConfirm(null); }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
