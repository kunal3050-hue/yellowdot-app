/**
 * Classroom Allocation — the school's rooms, and which class uses each.
 *
 * Saved on the server (/api/academics/classroom-allocations and
 * /api/academics/classrooms). Rooms are managed here; a class is the class
 * name the school's students carry, as on Teacher Allocation. The server is
 * the authority on double-bookings; the checks here only warn early.
 * Capacity is advisory: a class larger than its room is flagged, not refused.
 */
import { useState, useMemo, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import classroomAllocationService from "../../services/classroomAllocationService";
import { allocationError } from "../../services/teacherAllocationService";
import { timesOverlap, fmt12, fmtDate, todayLocal, PAGE_SIZE } from "./allocationFormat";
import {
  StatTile, StatusBadge, SortIcon, FormField, InfoRow, ConflictWarning,
  ConfirmDialog, EmptyState, Pagination,
} from "./AllocationUi";

const sameClass = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const hours = a => (a.startTime && a.endTime ? `${fmt12(a.startTime)} – ${fmt12(a.endTime)}` : "Not set");

/** Children in a class, from the class list the server sent. */
const studentsIn = (classes, name) => classes.find(c => sameClass(c.name, name))?.students ?? 0;

/** A warning when a class has more children than its room holds, else null. */
function overCapacity(alloc, room, classes) {
  const n = studentsIn(classes, alloc.className);
  return room && n > room.capacity ? `${alloc.className} has ${n} children; ${room.name} holds ${room.capacity}.` : null;
}

/** Why this room+class would be refused, judged from what the page has loaded. */
function bookingConflict(form, allocs, selfId, rooms) {
  if (!form.classroomId || !form.className.trim()) return null;
  const roomName = rooms.find(r => r.id === form.classroomId)?.name || "This room";
  const others = allocs.filter(a => a.classroomId === form.classroomId && a.id !== selfId);
  const dup = others.find(a => sameClass(a.className, form.className));
  if (dup) return `${roomName} is already allocated to ${dup.className}. Edit that allocation instead.`;
  if (form.status === "Active" && form.startTime && form.endTime) {
    const clash = others.find(a => a.status === "Active" && a.startTime && a.endTime &&
      timesOverlap(form.startTime, form.endTime, a.startTime, a.endTime));
    if (clash) return `${roomName} is booked for ${clash.className} from ${fmt12(clash.startTime)} to ${fmt12(clash.endTime)}.`;
  }
  return null;
}

function CloseButton({ onClick }) {
  return (
    <button type="button" className="btn btn-ghost btn-xs" onClick={onClick} aria-label="Close">
      <svg viewBox="0 0 20 20" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={1.8}>
        <path d="M4 4l12 12M16 4L4 16"/>
      </svg>
    </button>
  );
}

// ── Drawer: add or edit a room ─────────────────────────────────────────────────
function RoomDrawer({ room, maxCapacity, onClose, onSaved, onDeleted }) {
  const [form, setForm] = useState(room
    ? { name: room.name, capacity: String(room.capacity), status: room.status }
    : { name: "", capacity: "", status: "Active" });
  const [errors, setErrors]   = useState({});
  const [refused, setRefused] = useState(null);
  const [saving, setSaving]   = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function set(key, val) {
    setForm(f => ({ ...f, [key]: val }));
    setRefused(null);
    if (errors[key]) setErrors(e => ({ ...e, [key]: null }));
  }

  async function handleSave() {
    const e = {};
    const capacity = Number(form.capacity);
    if (!form.name.trim()) e.name = "Required";
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > maxCapacity) e.capacity = `A whole number from 1 to ${maxCapacity}`;
    setErrors(e);
    if (Object.keys(e).length || saving) return;
    setSaving(true);
    try {
      const body = { name: form.name.trim(), capacity, status: form.status };
      const res = room ? await classroomAllocationService.updateRoom(room.id, body) : await classroomAllocationService.createRoom(body);
      onSaved(res.room);
    } catch (err) {
      setRefused(allocationError(err));
      setSaving(false);
    }
  }

  async function handleDelete() {
    setConfirmDelete(false);
    setSaving(true);
    try {
      await classroomAllocationService.removeRoom(room.id);
      onDeleted(room.id);
    } catch (err) {
      setRefused(allocationError(err));
      setSaving(false);
    }
  }

  return (
    <>
      <div className="yd-drawer-overlay" onClick={onClose} />
      <div className="yd-drawer" style={{ width: 400 }} role="dialog" aria-label={room ? "Edit room" : "Add room"}>
        <div className="yd-drawer-header">
          <div style={{ fontWeight: 700, fontSize: 16, color: "#1C1917" }}>{room ? "Edit Room" : "Add Room"}</div>
          <CloseButton onClick={onClose} />
        </div>
        <div className="yd-drawer-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {refused && <ConflictWarning message={refused} />}
          <FormField label="Room name" required error={errors.name}>
            <input className="yd-input" value={form.name} maxLength={40} placeholder="e.g. Sunflower Room"
              onChange={e => set("name", e.target.value)} />
          </FormField>
          <FormField label="Capacity (children)" required error={errors.capacity}>
            <input className="yd-input" type="number" min={1} max={maxCapacity} step={1} value={form.capacity}
              onChange={e => set("capacity", e.target.value)} />
          </FormField>
          {room && (
            <FormField label="Status">
              <select className="yd-input" value={form.status} onChange={e => set("status", e.target.value)}>
                <option>Active</option>
                <option>Retired</option>
              </select>
              <span style={{ fontSize: 11, color: "#A8A29E" }}>A retired room can’t be allocated. It keeps its history.</span>
            </FormField>
          )}
        </div>
        <div className="yd-drawer-footer" style={{ justifyContent: room ? "space-between" : "flex-end" }}>
          {room && <button type="button" className="btn btn-danger btn-sm" disabled={saving} onClick={() => setConfirmDelete(true)}>Delete</button>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn btn-ghost btn-sm" disabled={saving} onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={handleSave}>
              {saving ? "Saving…" : room ? "Save Room" : "Add Room"}
            </button>
          </div>
        </div>
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title="Delete Room"
          message={`Delete ${room.name}? Only a room with no allocations can be deleted; otherwise retire it.`}
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  );
}

// ── Drawer: view, edit or add one allocation ───────────────────────────────────
function AllocationDrawer({ drawer, allocs, rooms, classes, onClose, onSaved, onRemove }) {
  const { alloc, mode: initMode } = drawer;
  const [mode, setMode] = useState(initMode);
  const [form, setForm] = useState(alloc
    ? { classroomId: alloc.classroomId, className: alloc.className, startTime: alloc.startTime, endTime: alloc.endTime,
        effectiveDate: alloc.effectiveDate, notes: alloc.notes, status: alloc.status }
    : { classroomId: "", className: "", startTime: "", endTime: "",
        effectiveDate: todayLocal(), notes: "", status: "Active" });
  const [errors, setErrors]   = useState({});
  const [refused, setRefused] = useState(null);
  const [saving, setSaving]   = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const isView = mode === "view", isEdit = mode === "edit", isAdd = mode === "add";
  const conflict = bookingConflict(form, allocs, alloc?.id, rooms);
  // Active rooms only, plus this allocation's own room if it has since retired.
  const roomChoices = rooms.filter(r => r.status === "Active" || r.id === alloc?.classroomId);
  const room = rooms.find(r => r.id === form.classroomId);
  const capacityWarning = form.className.trim() ? overCapacity(form, room, classes) : null;

  function set(key, val) {
    setForm(f => ({ ...f, [key]: val }));
    setRefused(null);
    if (errors[key]) setErrors(e => ({ ...e, [key]: null }));
  }

  function validate() {
    const e = {};
    if (!form.classroomId) e.classroomId = "Required";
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
        ? await classroomAllocationService.updateAllocation(alloc.id, payload)
        : await classroomAllocationService.createAllocation(payload);
      onSaved(allocation);
    } catch (err) {
      setRefused(allocationError(err));
      setSaving(false);
    }
  }

  const viewRoom = alloc && rooms.find(r => r.id === alloc.classroomId);

  return (
    <>
      <div className="yd-drawer-overlay" onClick={onClose} />
      <div className="yd-drawer" style={{ width: 420 }} role="dialog" aria-label={isAdd ? "Assign classroom" : "Classroom allocation"}>
        <div className="yd-drawer-header">
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: "#1C1917" }}>
              {isView ? alloc.roomName : isEdit ? "Edit Allocation" : "Assign Classroom"}
            </div>
            {isView && <div style={{ fontSize: 12, color: "#A8A29E", marginTop: 2 }}>{alloc.className} · {hours(alloc)}</div>}
          </div>
          <CloseButton onClick={onClose} />
        </div>

        <div className="yd-drawer-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {isView ? (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <StatusBadge status={alloc.status} />
                {viewRoom?.status === "Retired" && <StatusBadge status="Room retired" />}
              </div>
              {overCapacity(alloc, viewRoom, classes) && <ConflictWarning message={overCapacity(alloc, viewRoom, classes)} />}
              <div className="yd-card" style={{ padding: "16px 18px" }}>
                <InfoRow label="Room"           value={viewRoom ? `${alloc.roomName} (holds ${viewRoom.capacity})` : alloc.roomName} />
                <InfoRow label="Class"          value={`${alloc.className} (${studentsIn(classes, alloc.className)} children)`} />
                <InfoRow label="Hours"          value={hours(alloc)} />
                <InfoRow label="Effective from" value={fmtDate(alloc.effectiveDate)} />
                {alloc.notes && <InfoRow label="Notes" value={alloc.notes} />}
              </div>
            </>
          ) : (
            <>
              {(refused || conflict) && <ConflictWarning message={refused || conflict} />}
              {!refused && !conflict && capacityWarning && <ConflictWarning message={`${capacityWarning} You can still save.`} />}
              <FormField label="Room" required error={errors.classroomId}>
                <select className="yd-input" value={form.classroomId} onChange={e => set("classroomId", e.target.value)}>
                  <option value="">{roomChoices.length ? "Select a room" : "Add a room first"}</option>
                  {roomChoices.map(r => <option key={r.id} value={r.id}>{r.name} · holds {r.capacity}{r.status === "Retired" ? " (retired)" : ""}</option>)}
                </select>
              </FormField>
              <FormField label="Class" required error={errors.className}>
                <input className="yd-input" list="ca-classes" value={form.className} maxLength={60}
                  onChange={e => set("className", e.target.value)} placeholder="Choose or type a class" />
                <datalist id="ca-classes">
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
                <input type="date" className="yd-input" value={form.effectiveDate} onChange={e => set("effectiveDate", e.target.value)} />
              </FormField>
              <FormField label="Status">
                <select className="yd-input" value={form.status} onChange={e => set("status", e.target.value)}>
                  <option>Active</option>
                  <option>Inactive</option>
                </select>
              </FormField>
              <FormField label="Notes">
                <textarea className="yd-input" rows={3} value={form.notes} maxLength={300}
                  onChange={e => set("notes", e.target.value)} placeholder="Optional notes…" style={{ resize: "vertical" }} />
              </FormField>
            </>
          )}
        </div>

        <div className="yd-drawer-footer" style={{ justifyContent: isAdd ? "flex-end" : "space-between" }}>
          {!isAdd && <button type="button" className="btn btn-danger btn-sm" disabled={saving} onClick={() => setConfirmRemove(true)}>Remove</button>}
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
                  {saving ? "Saving…" : isEdit ? "Save Changes" : "Assign Classroom"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      {confirmRemove && (
        <ConfirmDialog
          title="Remove Allocation"
          message={`Remove ${alloc?.className} from ${alloc?.roomName}?`}
          onConfirm={() => { setConfirmRemove(false); onRemove(alloc); }}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────
export default function AcademicsClassroomAllocation() {
  const [data, setData]           = useState(null);   // { rooms, allocations, classes, maxCapacity }
  const [loadError, setLoadError] = useState(null);
  const [notice, setNotice]       = useState(null);
  const [search, setSearch]       = useState("");
  const [filterRoom, setFilterRoom]   = useState("");
  const [filterClass, setFilterClass] = useState("");
  const [sort, setSort]       = useState({ col: "roomName", dir: "asc" });
  const [page, setPage]       = useState(1);
  const [drawer, setDrawer]   = useState(null);         // allocation drawer
  const [roomDrawer, setRoomDrawer] = useState(null);   // { room } or { room: null } to add
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try { setData(await classroomAllocationService.load()); }
    catch (err) { setLoadError(allocationError(err)); }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    load();
  }, [load]);

  const allocs  = useMemo(() => data?.allocations || [], [data]);
  const rooms   = useMemo(() => data?.rooms || [], [data]);
  const classes = useMemo(() => data?.classes || [], [data]);
  const roomById = useMemo(() => new Map(rooms.map(r => [r.id, r])), [rooms]);

  const active      = allocs.filter(a => a.status === "Active");
  const activeRooms = rooms.filter(r => r.status === "Active");
  const housed      = classes.filter(c => active.some(a => sameClass(a.className, c.name)));
  const overfull    = active.filter(a => overCapacity(a, roomById.get(a.classroomId), classes));

  const filtered = useMemo(() => {
    let r = allocs;
    if (search) {
      const q = search.toLowerCase();
      r = r.filter(a => a.roomName.toLowerCase().includes(q) || a.className.toLowerCase().includes(q));
    }
    if (filterRoom)  r = r.filter(a => a.classroomId === filterRoom);
    if (filterClass) r = r.filter(a => sameClass(a.className, filterClass));
    return [...r].sort((a, b) => {
      const v1 = String(a[sort.col] || ""), v2 = String(b[sort.col] || "");
      return sort.dir === "asc" ? v1.localeCompare(v2) : v2.localeCompare(v1);
    });
  }, [allocs, search, filterRoom, filterClass, sort]);
  const slice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleSort = col => { setSort(s => ({ col, dir: s.col === col && s.dir === "asc" ? "desc" : "asc" })); setPage(1); };

  const handleSaved = () => { setDrawer(null); load(); };
  const handleRoomSaved = () => { setRoomDrawer(null); load(); };   // a rename also renames allocations
  const handleRoomDeleted = id => {
    setData(d => ({ ...d, rooms: d.rooms.filter(r => r.id !== id) }));
    setRoomDrawer(null);
  };
  const handleRemove = async alloc => {
    setNotice(null);
    setDrawer(null);
    try {
      await classroomAllocationService.removeAllocation(alloc.id);
      setData(d => ({ ...d, allocations: d.allocations.filter(a => a.id !== alloc.id) }));
    } catch (err) {
      setNotice(allocationError(err));
    }
  };

  return (
    <div style={{ padding: "32px 24px", maxWidth: 1100, margin: "0 auto" }}>
      <div className="yd-page-heading" style={{ marginBottom: 28 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "#1C1917", letterSpacing: "-0.02em", margin: 0 }}>
          Classroom Allocation
        </h1>
        <p style={{ fontSize: 13, color: "#A8A29E", margin: "4px 0 0" }}>
          Add your rooms and choose which class uses each, and when.
          Teachers are on <Link to="/academics/teacher-allocation">Teacher Allocation</Link>.
        </p>
      </div>

      {loadError && (
        <div className="yd-card" role="alert" style={{ padding: "18px 20px", marginBottom: 24, display: "flex",
          justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 13, color: "#B91C1C" }}>Could not load classrooms. {loadError}</span>
          <button type="button" className="btn btn-soft btn-sm" onClick={load}>Retry</button>
        </div>
      )}
      {!data && !loadError && <div style={{ fontSize: 13, color: "#A8A29E", padding: "24px 0" }}>Loading classrooms…</div>}

      {data && (
        <>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 24 }}>
            <StatTile label="Rooms" value={activeRooms.length}
              sub={rooms.length > activeRooms.length ? `${rooms.length - activeRooms.length} retired` : "In use or available"} />
            <StatTile label="Active Allocations" value={active.length} sub="Room and class pairs" accent="#7C3AED" />
            <StatTile label="Classes Housed" value={`${housed.length}/${classes.length}`}
              sub="Classes with an active room" accent="#059669" />
            <StatTile label="Over Capacity" value={overfull.length}
              sub={overfull.length ? overfull.map(a => `${a.className} in ${a.roomName}`).join(", ") : "Every class fits its room"}
              accent={overfull.length ? "#D97706" : "#A8A29E"} />
          </div>

          {notice && <div style={{ marginBottom: 16 }}><ConflictWarning message={notice} /></div>}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
            <div style={{ position: "relative", flex: "1 1 200px", minWidth: 180 }}>
              <svg style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
                viewBox="0 0 20 20" width={14} height={14} fill="none" stroke="#A8A29E" strokeWidth={2}>
                <circle cx="9" cy="9" r="6"/><path d="m15 15-3.5-3.5"/>
              </svg>
              <input className="yd-input" placeholder="Search rooms or classes…" value={search} aria-label="Search allocations"
                onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
            </div>
            <select className="yd-input" style={{ flex: "0 1 160px" }} value={filterRoom} aria-label="Filter by room"
              onChange={e => { setFilterRoom(e.target.value); setPage(1); }}>
              <option value="">All Rooms</option>
              {rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
            <select className="yd-input" style={{ flex: "0 1 160px" }} value={filterClass} aria-label="Filter by class"
              onChange={e => { setFilterClass(e.target.value); setPage(1); }}>
              <option value="">All Classes</option>
              {classes.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
            <button type="button" className="btn btn-primary btn-sm" style={{ marginLeft: "auto" }}
              disabled={!activeRooms.length} title={activeRooms.length ? undefined : "Add a room first"}
              onClick={() => setDrawer({ alloc: null, mode: "add" })}>
              + Assign Classroom
            </button>
          </div>

          <div className="yd-card" style={{ overflow: "hidden" }}>
            <div className="yd-table-wrap">
              <table className="yd-table">
                <thead>
                  <tr>
                    {[
                      { key: "roomName",      label: "Room" },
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
                    ? <EmptyState message={
                        allocs.length ? "Try adjusting your search or filters."
                          : rooms.length ? "Assign a room to a class to get started."
                          : "Add your rooms below, then assign them to classes."} />
                    : slice.map(a => {
                      const room = roomById.get(a.classroomId);
                      const over = a.status === "Active" && overCapacity(a, room, classes);
                      return (
                        <tr key={a.id} style={{ cursor: "pointer" }} onClick={() => setDrawer({ alloc: a, mode: "view" })}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{a.roomName}</div>
                            {room && <div style={{ fontSize: 11, color: "#A8A29E" }}>holds {room.capacity}{room.status === "Retired" ? " · retired" : ""}</div>}
                          </td>
                          <td>
                            <span style={{ fontSize: 11, fontWeight: 600, background: "#F3E8FF",
                              color: "#7E22CE", padding: "2px 8px", borderRadius: 6 }}>{a.className}</span>
                            {over && <div style={{ fontSize: 11, color: "#D97706", marginTop: 3 }}>{studentsIn(classes, a.className)} children: over capacity</div>}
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
                      );
                    })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} total={filtered.length} perPage={PAGE_SIZE} onChange={setPage} />
          </div>

          <div className="yd-card" style={{ marginTop: 24, padding: "20px 22px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "#1C1917" }}>Rooms</div>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => setRoomDrawer({ room: null })}>+ Add Room</button>
            </div>
            {rooms.length === 0 && <div style={{ fontSize: 12, color: "#A8A29E" }}>No rooms yet. Add each room your centre uses, with how many children it holds.</div>}
            {rooms.map(r => {
              const uses = active.filter(a => a.classroomId === r.id);
              return (
                <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0",
                  borderBottom: "1px solid #F5F3EF", fontSize: 12, opacity: r.status === "Retired" ? 0.6 : 1 }}>
                  <div style={{ flex: "0 0 200px" }}>
                    <div style={{ fontWeight: 600, color: "#1C1917" }}>{r.name}{r.status === "Retired" ? " (retired)" : ""}</div>
                    <div style={{ color: "#A8A29E" }}>holds {r.capacity}</div>
                  </div>
                  <div style={{ flex: 1, color: uses.length ? "#57534E" : "#059669" }}>
                    {uses.length ? uses.map(a => `${a.className} (${a.startTime ? hours(a) : "hours not set"})`).join(" · ") : r.status === "Retired" ? "" : "Available"}
                  </div>
                  <button type="button" className="btn btn-ghost btn-xs" onClick={() => setRoomDrawer({ room: r })}>Edit</button>
                </div>
              );
            })}
          </div>
        </>
      )}

      {drawer && (
        <AllocationDrawer
          key={drawer.alloc?.id || "new"}
          drawer={drawer} allocs={allocs} rooms={rooms} classes={classes}
          onClose={() => setDrawer(null)}
          onSaved={handleSaved}
          onRemove={handleRemove}
        />
      )}
      {roomDrawer && (
        <RoomDrawer
          key={roomDrawer.room?.id || "new-room"}
          room={roomDrawer.room} maxCapacity={data?.maxCapacity || 500}
          onClose={() => setRoomDrawer(null)}
          onSaved={handleRoomSaved}
          onDeleted={handleRoomDeleted}
        />
      )}
      {confirm && (
        <ConfirmDialog
          title="Remove Allocation"
          message={`Remove ${confirm.className} from ${confirm.roomName}?`}
          onConfirm={() => { handleRemove(confirm); setConfirm(null); }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
