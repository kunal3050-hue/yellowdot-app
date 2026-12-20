/**
 * Classroom Allocation — which room each batch uses.
 *
 * NOT SAVED YET: classes, batches, rooms and allocations below are sample
 * data held in the page, and changes are lost on reload. The page says so.
 * Teacher Allocation (its former sibling tab) is saved to the server.
 */
import { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { fmt12, fmtDate, timesOverlap, PAGE_SIZE } from "./allocationFormat";
import {
  StatTile, StatusBadge, SortIcon, FormField, InfoRow, ConflictWarning,
  ConfirmDialog, EmptyState, Pagination,
} from "./AllocationUi";

// ── Sample reference data ──────────────────────────────────────────────────────
const CLASS_OPTIONS = [
  { id: "1", name: "Playgroup",   code: "PG001" },
  { id: "2", name: "Nursery",     code: "NR001" },
  { id: "3", name: "Junior KG",   code: "JKG01" },
  { id: "4", name: "Senior KG",   code: "SKG01" },
  { id: "5", name: "Daycare",     code: "DC001" },
  { id: "6", name: "Abacus",      code: "AB001" },
  { id: "7", name: "Handwriting", code: "HW001" },
];

const BATCH_OPTIONS = [
  { id: "1", code: "PGB-AM", name: "Morning Batch",   classId: "1", className: "Playgroup",  startTime: "09:00", endTime: "12:00" },
  { id: "2", code: "PGB-PM", name: "Afternoon Batch", classId: "1", className: "Playgroup",  startTime: "13:00", endTime: "16:00" },
  { id: "3", code: "NRB-AM", name: "Morning Batch",   classId: "2", className: "Nursery",    startTime: "09:00", endTime: "12:00" },
  { id: "4", code: "NRB-PM", name: "Afternoon Batch", classId: "2", className: "Nursery",    startTime: "13:00", endTime: "16:00" },
  { id: "5", code: "JKB-AM", name: "Morning Batch",   classId: "3", className: "Junior KG",  startTime: "09:00", endTime: "12:00" },
  { id: "6", code: "SKB-AM", name: "Morning Batch",   classId: "4", className: "Senior KG",  startTime: "09:00", endTime: "12:00" },
];

const CLASSROOM_LIST = [
  { id: "R1", name: "Room 1",        capacity: 15 },
  { id: "R2", name: "Room 2",        capacity: 15 },
  { id: "R3", name: "Room 3",        capacity: 20 },
  { id: "R4", name: "Activity Room", capacity: 25 },
  { id: "R5", name: "Daycare Hall",  capacity: 30 },
];



const SEED_CLASSROOM_ALLOCS = [
  { id: "CA1", classroomId: "R1", classroomName: "Room 1",        classroomCapacity: 15,
    batchId: "1", batchCode: "PGB-AM", batchName: "Morning Batch",
    classId: "1", className: "Playgroup", startTime: "09:00", endTime: "12:00",
    effectiveDate: "2025-06-01", notes: "", status: "Active" },
  { id: "CA2", classroomId: "R2", classroomName: "Room 2",        classroomCapacity: 15,
    batchId: "2", batchCode: "PGB-PM", batchName: "Afternoon Batch",
    classId: "1", className: "Playgroup", startTime: "13:00", endTime: "16:00",
    effectiveDate: "2025-06-01", notes: "", status: "Active" },
  { id: "CA3", classroomId: "R3", classroomName: "Room 3",        classroomCapacity: 20,
    batchId: "3", batchCode: "NRB-AM", batchName: "Morning Batch",
    classId: "2", className: "Nursery", startTime: "09:00", endTime: "12:00",
    effectiveDate: "2025-06-01", notes: "", status: "Active" },
  { id: "CA4", classroomId: "R4", classroomName: "Activity Room", classroomCapacity: 25,
    batchId: "4", batchCode: "NRB-PM", batchName: "Afternoon Batch",
    classId: "2", className: "Nursery", startTime: "13:00", endTime: "16:00",
    effectiveDate: "2025-06-01", notes: "", status: "Active" },
  { id: "CA5", classroomId: "R2", classroomName: "Room 2",        classroomCapacity: 15,
    batchId: "5", batchCode: "JKB-AM", batchName: "Morning Batch",
    classId: "3", className: "Junior KG", startTime: "09:00", endTime: "12:00",
    effectiveDate: "2025-06-01", notes: "", status: "Active" },
  { id: "CA6", classroomId: "R5", classroomName: "Daycare Hall",  classroomCapacity: 30,
    batchId: "6", batchCode: "SKB-AM", batchName: "Morning Batch",
    classId: "4", className: "Senior KG", startTime: "09:00", endTime: "12:00",
    effectiveDate: "2025-06-01", notes: "", status: "Active" },
];

// ── Classroom Drawer ───────────────────────────────────────────────────────────
function ClassroomDrawer({ drawer, allocs, onClose, onSave, onRemove }) {
  const { alloc, mode: initMode } = drawer;
  const [mode, setMode] = useState(initMode);
  const [form, setForm] = useState(
    alloc
      ? { classroomId: alloc.classroomId, classId: alloc.classId, batchId: alloc.batchId,
          effectiveDate: alloc.effectiveDate, notes: alloc.notes, status: alloc.status }
      : { classroomId: "", classId: "", batchId: "",
          effectiveDate: new Date().toISOString().slice(0, 10), notes: "", status: "Active" }
  );
  const [errors, setErrors]       = useState({});
  const [conflict, setConflict]   = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const isView = mode === "view";
  const isEdit = mode === "edit";
  const isAdd  = mode === "add";

  const batchesForClass = BATCH_OPTIONS.filter(b => !form.classId || b.classId === form.classId);

  function checkConflict(f) {
    if (!f.classroomId || !f.batchId) return null;
    const batch    = BATCH_OPTIONS.find(b => b.id === f.batchId);
    if (!batch) return null;
    const room = CLASSROOM_LIST.find(r => r.id === f.classroomId);
    const dup = allocs.find(a =>
      a.classroomId === f.classroomId && a.batchId === f.batchId && (!alloc || a.id !== alloc.id)
    );
    if (dup) return `${room?.name} is already assigned to ${dup.batchCode} — ${dup.batchName}.`;
    const overlap = allocs.find(a =>
      a.classroomId === f.classroomId && a.batchId !== f.batchId &&
      (!alloc || a.id !== alloc.id) &&
      timesOverlap(batch.startTime, batch.endTime, a.startTime, a.endTime)
    );
    if (overlap) return `Overlap: ${room?.name} is already in use for ${overlap.batchCode} (${fmt12(overlap.startTime)} – ${fmt12(overlap.endTime)}).`;
    return null;
  }

  function set(key, val) {
    const f = { ...form, [key]: val };
    if (key === "classId") f.batchId = "";
    setForm(f);
    setConflict(checkConflict(f));
    if (errors[key]) setErrors(e => ({ ...e, [key]: null }));
  }

  function validate() {
    const e = {};
    if (!form.classroomId)   e.classroomId   = "Required";
    if (!form.batchId)       e.batchId       = "Required";
    if (!form.effectiveDate) e.effectiveDate = "Required";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function handleSave() {
    if (!validate()) return;
    const c = checkConflict(form);
    if (c) { setConflict(c); return; }
    const batch    = BATCH_OPTIONS.find(b => b.id === form.batchId);
    const room     = CLASSROOM_LIST.find(r => r.id === form.classroomId);
    onSave({
      ...(alloc || {}),
      id: alloc?.id || `CA${Date.now()}`,
      classroomId: form.classroomId, classroomName: room.name, classroomCapacity: room.capacity,
      batchId: form.batchId, batchCode: batch.code, batchName: batch.name,
      classId: batch.classId, className: batch.className,
      startTime: batch.startTime, endTime: batch.endTime,
      effectiveDate: form.effectiveDate, notes: form.notes, status: form.status,
    });
  }

  const roomAllocs = alloc ? allocs.filter(a => a.classroomId === alloc.classroomId) : [];

  return (
    <>
      <div className="yd-drawer-overlay" onClick={onClose} />
      <div className="yd-drawer" style={{ width: 420 }}>
        <div className="yd-drawer-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: "#1C1917" }}>
              {isView ? alloc.classroomName : isEdit ? "Edit Allocation" : "Assign Classroom"}
            </div>
            {isView && <div style={{ fontSize: 12, color: "#A8A29E", marginTop: 2 }}>
              Cap: {alloc.classroomCapacity} · {alloc.batchCode}
            </div>}
          </div>
          <button className="btn btn-ghost btn-xs" onClick={onClose}>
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
                  borderRadius: 99, fontSize: 11, fontWeight: 600, background: "#F3E8FF", color: "#7E22CE" }}>
                  {alloc.className}
                </span>
              </div>
              <div className="yd-card" style={{ padding: "16px 18px" }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#A8A29E", textTransform: "uppercase",
                  letterSpacing: "0.06em", marginBottom: 8 }}>Classroom Information</div>
                <InfoRow label="Classroom"      value={alloc.classroomName} />
                <InfoRow label="Capacity"       value={`${alloc.classroomCapacity} students`} />
                <InfoRow label="Effective Date" value={fmtDate(alloc.effectiveDate)} />
                {alloc.notes && <InfoRow label="Notes" value={alloc.notes} />}
              </div>
              <div className="yd-card" style={{ padding: "16px 18px" }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#A8A29E", textTransform: "uppercase",
                  letterSpacing: "0.06em", marginBottom: 8 }}>Batch Assignment</div>
                <InfoRow label="Batch Code" value={alloc.batchCode} />
                <InfoRow label="Batch Name" value={alloc.batchName} />
                <InfoRow label="Class"      value={alloc.className} />
                <InfoRow label="Timing"     value={`${fmt12(alloc.startTime)} – ${fmt12(alloc.endTime)}`} />
              </div>
              <div className="yd-card" style={{ padding: "16px 18px" }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: "#A8A29E", textTransform: "uppercase",
                  letterSpacing: "0.06em", marginBottom: 8 }}>Utilization</div>
                <InfoRow label="Total Sessions" value={`${roomAllocs.length} allocation(s)`} />
                <InfoRow label="Occupancy"      value={alloc.status === "Active" ? "Occupied" : "Available"} />
              </div>
            </>
          ) : (
            <>
              {conflict && <ConflictWarning message={conflict} />}
              <FormField label="Classroom" required error={errors.classroomId}>
                <select className="yd-input" value={form.classroomId} onChange={e => set("classroomId", e.target.value)}>
                  <option value="">Select classroom</option>
                  {CLASSROOM_LIST.map(r => <option key={r.id} value={r.id}>{r.name} (Cap: {r.capacity})</option>)}
                </select>
              </FormField>
              <FormField label="Class">
                <select className="yd-input" value={form.classId} onChange={e => set("classId", e.target.value)}>
                  <option value="">All classes</option>
                  {CLASS_OPTIONS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </FormField>
              <FormField label="Batch" required error={errors.batchId}>
                <select className="yd-input" value={form.batchId} onChange={e => set("batchId", e.target.value)}>
                  <option value="">Select batch</option>
                  {batchesForClass.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.className} {b.name} ({fmt12(b.startTime)} – {fmt12(b.endTime)})
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Effective Date" required error={errors.effectiveDate}>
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
                <textarea className="yd-input" rows={3} value={form.notes}
                  onChange={e => set("notes", e.target.value)}
                  placeholder="Optional notes…" style={{ resize: "vertical" }} />
              </FormField>
            </>
          )}
        </div>

        <div className="yd-drawer-footer" style={{ justifyContent: isAdd ? "flex-end" : "space-between" }}>
          {isView && (
            <>
              <button className="btn btn-danger btn-sm" onClick={() => setConfirmRemove(true)}>Remove</button>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
                <button className="btn btn-primary btn-sm" onClick={() => setMode("edit")}>Edit</button>
              </div>
            </>
          )}
          {isEdit && (
            <>
              <button className="btn btn-danger btn-sm" onClick={() => setConfirmRemove(true)}>Remove</button>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn btn-ghost btn-sm" onClick={() => setMode("view")}>Cancel</button>
                <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={!!conflict}>Save Changes</button>
              </div>
            </>
          )}
          {isAdd && (
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
              <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={!!conflict}>Assign Classroom</button>
            </div>
          )}
        </div>
      </div>
      {confirmRemove && (
        <ConfirmDialog
          title="Remove Allocation"
          message={`Remove ${alloc?.classroomName} from ${alloc?.batchCode}? This action cannot be undone.`}
          onConfirm={() => { onRemove(alloc.id); setConfirmRemove(false); onClose(); }}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function AcademicsClassroomAllocation() {
  const [classroomAllocs, setClassroomAllocs] = useState(SEED_CLASSROOM_ALLOCS);
  const [cSearch,         setCSearch]         = useState("");
  const [cFilterClass,    setCFilterClass]    = useState("");
  const [cFilterBatch,    setCFilterBatch]    = useState("");
  const [cSort,           setCSort]           = useState({ col: "classroomName", dir: "asc" });
  const [cPage,           setCPage]           = useState(1);
  const [cDrawer,         setCDrawer]         = useState(null);
  const [cConfirm,        setCConfirm]        = useState(null);

  const assignedClassrooms = new Set(classroomAllocs.map(a => a.classroomId)).size;
  const handleCSort = col => setCSort(s => ({ col, dir: s.col === col && s.dir === "asc" ? "desc" : "asc" }));

  const filteredClassroom = useMemo(() => {
    let r = classroomAllocs;
    if (cSearch) {
      const q = cSearch.toLowerCase();
      r = r.filter(a =>
        a.classroomName.toLowerCase().includes(q) ||
        a.batchCode.toLowerCase().includes(q)     ||
        a.className.toLowerCase().includes(q)
      );
    }
    if (cFilterClass) r = r.filter(a => a.classId === cFilterClass);
    if (cFilterBatch) r = r.filter(a => a.batchId === cFilterBatch);
    return [...r].sort((a, b) => {
      const v1 = String(a[cSort.col] || ""), v2 = String(b[cSort.col] || "");
      return cSort.dir === "asc" ? v1.localeCompare(v2) : v2.localeCompare(v1);
    });
  }, [classroomAllocs, cSearch, cFilterClass, cFilterBatch, cSort]);

  const cTotal = filteredClassroom.length;
  const cSlice = filteredClassroom.slice((cPage - 1) * PAGE_SIZE, cPage * PAGE_SIZE);

  const handleSaveClassroom = record => {
    setClassroomAllocs(prev =>
      prev.some(a => a.id === record.id) ? prev.map(a => a.id === record.id ? record : a) : [...prev, record]
    );
    setCDrawer(null);
  };
  const handleRemoveClassroom = id => {
    setClassroomAllocs(prev => prev.filter(a => a.id !== id));
    setCDrawer(null);
  };

  return (
    <div style={{ padding: "32px 24px", maxWidth: 1100, margin: "0 auto" }}>
      <div className="yd-page-heading" style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "#1C1917", letterSpacing: "-0.02em", margin: 0 }}>
          Classroom Allocation
        </h1>
        <p style={{ fontSize: 13, color: "#A8A29E", margin: "4px 0 0" }}>
          Assign classrooms to batches. Teachers are allocated on <Link to="/academics/teacher-allocation">Teacher Allocation</Link>.
        </p>
      </div>

      <div role="note" style={{ marginBottom: 20 }}>
        <ConflictWarning message="Sample data: classroom allocations are not saved yet, and changes here are lost when you leave the page." />
      </div>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 24 }}>
        <StatTile label="Classroom Allocations" value={classroomAllocs.length} sub="Rooms assigned to batches" />
        <StatTile label="Assigned Classrooms" value={`${assignedClassrooms}/${CLASSROOM_LIST.length}`}
          sub="Classrooms allocated to batches" accent="#7C3AED" />
        <StatTile label="Available Classrooms" value={CLASSROOM_LIST.length - assignedClassrooms}
          sub="Rooms with no batch" accent="#059669" />
      </div>
        <div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
            <div style={{ position: "relative", flex: "1 1 200px", minWidth: 180 }}>
              <svg style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
                viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="#A8A29E" strokeWidth={2}>
                <circle cx="9" cy="9" r="6"/><path d="m15 15-3.5-3.5"/>
              </svg>
              <input className="yd-input" placeholder="Search classrooms, batches…" value={cSearch}
                onChange={e => { setCSearch(e.target.value); setCPage(1); }}
                style={{ paddingLeft: 32 }} />
            </div>
            <select className="yd-input" style={{ flex: "0 1 150px" }} value={cFilterClass}
              onChange={e => { setCFilterClass(e.target.value); setCFilterBatch(""); setCPage(1); }}>
              <option value="">All Classes</option>
              {CLASS_OPTIONS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className="yd-input" style={{ flex: "0 1 160px" }} value={cFilterBatch}
              onChange={e => { setCFilterBatch(e.target.value); setCPage(1); }}>
              <option value="">All Batches</option>
              {BATCH_OPTIONS.filter(b => !cFilterClass || b.classId === cFilterClass)
                .map(b => <option key={b.id} value={b.id}>{b.code} — {b.name}</option>)}
            </select>
            <button className="btn btn-primary btn-sm" style={{ marginLeft: "auto" }}
              onClick={() => setCDrawer({ alloc: null, mode: "add" })}>
              + Assign Classroom
            </button>
          </div>

          <div className="yd-card" style={{ overflow: "hidden" }}>
            <div className="yd-table-wrap">
              <table className="yd-table">
                <thead>
                  <tr>
                    {[
                      { key: "classroomName",     label: "Classroom" },
                      { key: "classroomCapacity", label: "Capacity"  },
                      { key: "className",         label: "Class"     },
                      { key: "batchCode",         label: "Batch"     },
                      { key: "startTime",         label: "Timing"    },
                      { key: "status",            label: "Status"    },
                    ].map(col => (
                      <th key={col.key} style={{ cursor: "pointer", userSelect: "none", whiteSpace: "nowrap" }}
                        onClick={() => { handleCSort(col.key); setCPage(1); }}>
                        {col.label}<SortIcon active={cSort.col === col.key} dir={cSort.dir} />
                      </th>
                    ))}
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {cSlice.length === 0
                    ? <EmptyState message="Try adjusting your search or filters." />
                    : cSlice.map(a => (
                      <tr key={a.id} style={{ cursor: "pointer" }}
                        onClick={() => setCDrawer({ alloc: a, mode: "view" })}>
                        <td style={{ fontWeight: 600 }}>{a.classroomName}</td>
                        <td style={{ color: "#78716C" }}>{a.classroomCapacity}</td>
                        <td>{a.className}</td>
                        <td>
                          <span style={{ fontSize: 11, fontWeight: 600, background: "#F3E8FF",
                            color: "#7E22CE", padding: "2px 8px", borderRadius: 6 }}>{a.batchCode}</span>
                          {" "}<span style={{ fontSize: 12, color: "#78716C" }}>{a.batchName}</span>
                        </td>
                        <td style={{ fontSize: 12, color: "#57534E", whiteSpace: "nowrap" }}>
                          {fmt12(a.startTime)} – {fmt12(a.endTime)}
                        </td>
                        <td><StatusBadge status={a.status} /></td>
                        <td onClick={e => e.stopPropagation()}>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button className="btn btn-soft btn-xs"
                              onClick={() => setCDrawer({ alloc: a, mode: "edit" })}>Reassign</button>
                            <button className="btn btn-ghost btn-xs"
                              onClick={() => setCConfirm(a.id)}>Remove</button>
                          </div>
                        </td>
                      </tr>
                    ))
                  }
                </tbody>
              </table>
            </div>
            <Pagination page={cPage} total={cTotal} perPage={PAGE_SIZE} onChange={setCPage} />
          </div>
        </div>

      <div style={{ display: "flex", gap: 16, marginTop: 24, flexWrap: "wrap" }}>
        <div className="yd-card" style={{ flex: 1, minWidth: 260, padding: "20px 22px" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#1C1917", marginBottom: 14 }}>
            Classroom Utilization Overview
          </div>
          <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
            {[
              { label: "Total",      value: CLASSROOM_LIST.length,                          color: "#1C1917" },
              { label: "Allocated",  value: assignedClassrooms,                             color: "#7C3AED" },
              { label: "Available",  value: CLASSROOM_LIST.length - assignedClassrooms,     color: "#059669" },
            ].map(m => (
              <div key={m.label} style={{ flex: 1, textAlign: "center", padding: "10px 0",
                background: "#FAFAF8", borderRadius: 10 }}>
                <div style={{ fontSize: 20, fontWeight: 700, color: m.color }}>{m.value}</div>
                <div style={{ fontSize: 11, color: "#A8A29E", marginTop: 2 }}>{m.label}</div>
              </div>
            ))}
          </div>
          {CLASSROOM_LIST.map(r => {
            const count = classroomAllocs.filter(a => a.classroomId === r.id).length;
            return (
              <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <span style={{ fontSize: 12, color: "#57534E", flex: 1 }}>{r.name}</span>
                <div style={{ flex: 2, height: 6, background: "#F5F3EF", borderRadius: 99 }}>
                  <div style={{ height: "100%", borderRadius: 99,
                    width: count > 0 ? "100%" : "0%", background: count > 0 ? "#7C3AED" : "transparent" }} />
                </div>
                <span style={{ fontSize: 11, color: "#A8A29E", minWidth: 16, textAlign: "right" }}>{count}</span>
              </div>
            );
          })}
        </div>
      </div>

      {cDrawer && (
        <ClassroomDrawer
          drawer={cDrawer} allocs={classroomAllocs}
          onClose={() => setCDrawer(null)}
          onSave={handleSaveClassroom}
          onRemove={handleRemoveClassroom}
        />
      )}
      {cConfirm && (
        <ConfirmDialog
          title="Remove Allocation"
          message="Remove this classroom allocation? This action cannot be undone."
          onConfirm={() => { handleRemoveClassroom(cConfirm); setCConfirm(null); }}
          onCancel={() => setCConfirm(null)}
        />
      )}
    </div>
  );
}
