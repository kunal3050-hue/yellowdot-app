/**
 * Classes — the school's classes (Playgroup, Nursery, Daycare…).
 *
 * Saved on the server (/api/academics/classes). This is the list every class
 * picker reads (Lesson Plans, Timetable, Notices, Holidays…). Children carry a
 * class name; creating a class links the children carrying its name, and a
 * rename reaches those children and the class's batches and allocations.
 *
 * Redesign 2026-12-31 (drawings: docs/classes-redesign): the counts are the
 * views; one row per class with its next step as the one button; clicking a
 * class opens it beside the list with a setup checklist (children, lead
 * teacher, room, timetable), its batches and its children. Edit, Mark
 * inactive and Delete live in the ⋯ menu. Only the centre's leaders may
 * change classes (the server says so: canEdit).
 */
import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import classService, { classError } from "../../services/classService";
import { fmt12 } from "./allocationFormat";
import "./classes.css";

const COLOURS = ["#B45309", "#0E7490", "#4338CA", "#047857", "#9A3412", "#7C3AED"];
const colourOf = name => COLOURS[((name || "?").charCodeAt(0) + (name || "").length) % COLOURS.length];
const initials = name => (name || "?").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
const keyOf = name => String(name || "").trim().toLowerCase().replace(/\s+/g, " ");

// Names schools often use; the ones not set up yet are offered as quick picks.
const COMMON = ["Playgroup", "Nursery", "Junior KG", "Senior KG", "Daycare", "Abacus", "Handwriting"];
const AGES = ["6 months", "1 yr", "1.5 yrs", "2 yrs", "2.5 yrs", "3 yrs", "4 yrs", "5 yrs", "6 yrs", "8 yrs", "10 yrs"];
const AGE_RE = /^\s*(.+?)\s*[–-]\s*(.+?)\s*$/;

/** "2 – 3 yrs" → ["2 yrs", "3 yrs"] when both ends are on the list; else null (kept as typed). */
function splitAges(text) {
  const m = AGE_RE.exec(text || "");
  if (!m) return null;
  const norm = v => {
    const s = v.trim().replace(/years?$/i, "yrs").replace(/\byr\b/, "yr");
    if (AGES.includes(s)) return s;
    const n = /^(\d+(?:\.\d)?)$/.exec(s);
    if (n) return AGES.find(a => a.startsWith(`${n[1]} `)) || null;
    return AGES.find(a => a.replace(/s$/, "") === s.replace(/s$/, "")) || null;
  };
  let to = norm(m[2]);
  let from = norm(m[1]) || (to && to.endsWith("yrs") ? norm(`${m[1]} yrs`) : null);
  return from && to ? [from, to] : null;
}
const joinAges = (from, to) => (from && to ? `${from} – ${to}` : from || to || "");

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function useToast() {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const show = useCallback((msg, bad = false) => {
    clearTimeout(timer.current);
    setToast({ msg, bad });
    timer.current = setTimeout(() => setToast(null), 3800);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { toast, show };
}

// ── ⋯ menu ──────────────────────────────────────────────────────────────────
function MoreMenu({ cls, onEdit, onToggle, onDelete }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const pick = fn => e => { e.stopPropagation(); setOpen(false); fn(cls); };
  return (
    <div className="cl-more" ref={ref} onClick={e => e.stopPropagation()}>
      <button type="button" aria-label={`More for ${cls.name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>⋯</button>
      {open && (
        <div className="cl-menu" role="menu">
          <button type="button" role="menuitem" onClick={pick(onEdit)}>Edit</button>
          <button type="button" role="menuitem" onClick={pick(onToggle)}>{cls.status === "Active" ? "Mark inactive" : "Make active again"}</button>
          <button type="button" role="menuitem" className="cl-danger" onClick={pick(onDelete)}>Delete class</button>
        </div>
      )}
    </div>
  );
}

// ── Add / edit drawer ───────────────────────────────────────────────────────
function ClassDrawer({ cls, preset = "", classes, notSetUp, onSave, onClose }) {
  const isEdit = !!cls;
  const first = splitAges(cls?.ageGroup);
  const [name, setName] = useState(cls?.name || preset);
  const [from, setFrom] = useState(first?.[0] || "");
  const [to, setTo] = useState(first?.[1] || "");
  const [freeAges, setFreeAges] = useState(cls && !first ? cls.ageGroup || "" : "");
  const [showMore, setShowMore] = useState(!!(cls?.code || cls?.description));
  const [code, setCode] = useState(cls?.code || "");
  const [description, setDescription] = useState(cls?.description || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const nameRef = useRef(null);
  useEffect(() => { nameRef.current?.focus(); }, []);
  useEffect(() => {
    const esc = e => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const taken = new Set(classes.filter(c => c.id !== cls?.id).map(c => keyOf(c.name)));
  const picks = isEdit ? [] : [...new Set([...notSetUp.map(n => n.name), ...COMMON])].filter(n => !taken.has(keyOf(n))).slice(0, 6);
  const clash = name.trim() && taken.has(keyOf(name));
  const waiting = notSetUp.find(n => keyOf(n.name) === keyOf(name));
  const renamed = isEdit && name.trim() && keyOf(name) !== keyOf(cls.name);

  const submit = async e => {
    e.preventDefault();
    if (!name.trim()) { setError("Give the class a name."); return; }
    if (clash) { setError(`There is already a class called ${name.trim()}.`); return; }
    setSaving(true); setError("");
    const ageGroup = freeAges.trim() || joinAges(from, to);
    const err = await onSave({ name: name.trim(), ageGroup, code: code.trim(), description: description.trim(), status: cls?.status || "Active" });
    setSaving(false);
    if (err) setError(err);
  };

  return (
    <>
      <div className="cl-dim" onClick={onClose} />
      <aside className="cl-drawer" role="dialog" aria-modal="true" aria-label={isEdit ? `Edit ${cls.name}` : "Add a class"}>
        <form onSubmit={submit} noValidate>
          <h2>{isEdit ? `Edit ${cls.name}` : "Add a class"}</h2>
          <span className="cl-soft">{isEdit ? "Changes show everywhere the class appears." : "Children, teachers and rooms are added after."}</span>

          <div className="cl-f">
            <label htmlFor="cl-name">Class name</label>
            <input id="cl-name" ref={nameRef} className={`cl-in ${clash ? "cl-in--bad" : ""}`} value={name} maxLength={60}
              placeholder="e.g. Junior KG" onChange={e => { setName(e.target.value); setError(""); }} />
          </div>

          {picks.length > 0 && (
            <div className="cl-f">
              <span className="cl-label">Quick pick <em>· names you may not have yet</em></span>
              <div className="cl-chips">
                {picks.map(p => (
                  <button key={p} type="button" className="cl-chip" aria-pressed={keyOf(name) === keyOf(p)} onClick={() => { setName(p); setError(""); }}>{p}</button>
                ))}
              </div>
            </div>
          )}

          <div className="cl-f">
            <span className="cl-label">Ages <em>· optional</em></span>
            {freeAges ? (
              <input className="cl-in" value={freeAges} maxLength={30} aria-label="Ages" onChange={e => setFreeAges(e.target.value)} />
            ) : (
              <div className="cl-ages">
                <select className="cl-in" value={from} aria-label="Youngest age" onChange={e => setFrom(e.target.value)}>
                  <option value="">From</option>{AGES.map(a => <option key={a}>{a}</option>)}
                </select>
                <span className="cl-soft">to</span>
                <select className="cl-in" value={to} aria-label="Oldest age" onChange={e => setTo(e.target.value)}>
                  <option value="">To</option>{AGES.map(a => <option key={a}>{a}</option>)}
                </select>
              </div>
            )}
          </div>

          {showMore ? (
            <>
              <div className="cl-f">
                <label htmlFor="cl-code">Code <em>· optional, letters and numbers</em></label>
                <input id="cl-code" className="cl-in" value={code} maxLength={12} placeholder="e.g. JKG" onChange={e => setCode(e.target.value.toUpperCase())} />
              </div>
              <div className="cl-f">
                <label htmlFor="cl-desc">Description <em>· optional</em></label>
                <textarea id="cl-desc" className="cl-in" value={description} maxLength={300} onChange={e => setDescription(e.target.value)} />
              </div>
            </>
          ) : (
            <div className="cl-f"><button type="button" className="cl-link" onClick={() => setShowMore(true)}>＋ Code and description</button></div>
          )}

          {!isEdit && waiting && (
            <div className="cl-note">Children whose record already says “{waiting.name}” are placed in this class when you save: <b>{plural(waiting.students, "child", "children")}</b>.</div>
          )}
          {renamed && (
            <div className="cl-note">The new name reaches this class’s children, batches, teachers, rooms, timetable and cameras.</div>
          )}
          {error && <div className="cl-note cl-note--bad" role="alert">{error}</div>}

          <div className="cl-spacer" />
          <div className="cl-foot">
            <button type="button" className="cl-btn" onClick={onClose}>Cancel</button>
            <button type="submit" className="cl-btn cl-btn--y" disabled={saving}>{saving ? "Saving…" : isEdit ? "Save" : "Add class"}</button>
          </div>
        </form>
      </aside>
    </>
  );
}

// ── The open class ──────────────────────────────────────────────────────────
function ClassPanel({ cls, canEdit, onClose, onEdit, onToggle, onDelete }) {
  const navigate = useNavigate();
  const leads = cls.teachers.filter(t => t.role === "lead");
  const assistants = cls.teachers.filter(t => t.role !== "lead");
  const steps = [
    { label: "Children placed", done: cls.students > 0,
      sub: cls.students > 0 ? plural(cls.students, "child", "children") : "No children in this class yet",
      act: ["Move children", "/academics/student-allocation"] },
    { label: "Lead teacher", done: leads.length > 0,
      sub: leads.length
        ? [leads.map(t => t.name).join(", "), assistants.length ? `${plural(assistants.length, "assistant", "assistants")}` : ""].filter(Boolean).join(" · ")
        : assistants.length ? `Only assistants so far: ${assistants.map(t => t.name).join(", ")}` : "Parents’ chat messages go to all staff until one is set",
      act: ["Assign", `/academics/teacher-allocation?assign=${encodeURIComponent(cls.id)}`], primary: true },
    { label: "Room", done: !!cls.roomName, sub: cls.roomName || "Optional", act: ["Book a room", "/academics/classroom-allocation"] },
    { label: "Timetable", done: cls.hasTimetable, sub: cls.hasTimetable ? "Parents see it on their phone" : "Optional · parents see it on their phone",
      act: [cls.hasTimetable ? "Open" : "Make one", `/timetable?class=${encodeURIComponent(cls.id)}`] },
  ];
  const done = steps.filter(s => s.done).length;
  const shown = cls.children.slice(0, 12);

  return (
    <section className="cl-card cl-panel" aria-label={cls.name}>
      <div className="cl-ph">
        <span className="cl-dot" style={{ background: colourOf(cls.name) }}>{cls.name[0]?.toUpperCase()}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2>{cls.name}</h2>
          <span className="cl-soft">{[cls.ageGroup, cls.code, cls.status].filter(Boolean).join(" · ")}</span>
        </div>
        {canEdit && <button type="button" className="cl-btn cl-btn--sm" onClick={() => onEdit(cls)}>Edit</button>}
        {canEdit && <MoreMenu cls={cls} onEdit={onEdit} onToggle={onToggle} onDelete={onDelete} />}
        <button type="button" className="cl-close" aria-label="Close" onClick={onClose}>×</button>
      </div>
      {cls.description && <p className="cl-soft" style={{ marginTop: 10 }}>{cls.description}</p>}

      <div className="cl-sec">
        <h3>Set up {cls.name} <span>{done} of {steps.length} done</span></h3>
        {steps.map(s => (
          <div className="cl-step" key={s.label}>
            <span className={`cl-tick ${s.done ? "cl-tick--done" : ""}`} aria-label={s.done ? "Done" : "Not done"}>{s.done ? "✓" : ""}</span>
            <div><b>{s.label}</b><span className="cl-soft">{s.sub}</span></div>
            {(!s.done || s.act[0] === "Open") && (
              <button type="button" className={`cl-btn cl-btn--sm ${s.primary && !s.done ? "cl-btn--y" : ""}`} onClick={() => navigate(s.act[1])}>{s.act[0]}</button>
            )}
          </div>
        ))}
      </div>

      <div className="cl-sec">
        <h3>Batches <button type="button" className="cl-link" onClick={() => navigate("/academics/batches")}>＋ Add batch</button></h3>
        {cls.batchList.length === 0 ? (
          <span className="cl-soft">None. The whole class runs as one group, which is fine for most classes.</span>
        ) : cls.batchList.map(b => (
          <div className="cl-batch" key={b.id}>
            <span><b>{b.name}</b>{b.status !== "Active" && <span className="cl-soft">Inactive</span>}</span>
            <span className="cl-soft" style={{ textAlign: "right" }}>
              {b.startTime && b.endTime ? `${fmt12(b.startTime)} – ${fmt12(b.endTime)}` : ""}
              <br />{b.capacity ? `${b.children} of ${b.capacity}` : plural(b.children, "child", "children")}
            </span>
          </div>
        ))}
      </div>

      <div className="cl-sec">
        <h3>Children · {cls.students} <button type="button" className="cl-link" onClick={() => navigate("/academics/student-allocation")}>Move children ›</button></h3>
        {cls.children.length === 0 ? (
          <span className="cl-soft">No children yet. Place them from Student Enrollment.</span>
        ) : (
          <div className="cl-faces">
            {shown.map(k => (
              <button type="button" key={k.id} className="cl-face" title={k.name} onClick={() => navigate(`/student-profile/${encodeURIComponent(k.id)}`)}>
                {k.photo ? <img src={k.photo} alt="" /> : <i style={{ background: colourOf(k.name) }}>{initials(k.name)}</i>}
                {k.name.split(" ")[0]}
              </button>
            ))}
            {cls.children.length > shown.length && (
              <button type="button" className="cl-face cl-face--more" onClick={() => navigate("/academics/student-allocation")}>+{cls.children.length - shown.length} more</button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function AcademicsClasses() {
  const navigate = useNavigate();
  const { toast, show } = useToast();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [view, setView] = useState("all");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState("");
  const [drawer, setDrawer] = useState(null);   // { cls } for edit, { cls: null } for add
  const [confirm, setConfirm] = useState(null); // class to delete
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoadError("");
    try { setData(await classService.load()); }
    catch (e) { setLoadError(classError(e, "Could not load the classes.")); }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    load();
  }, [load]);

  const classes = useMemo(() => data?.classes || [], [data]);
  const notSetUp = useMemo(() => data?.notSetUp || [], [data]);
  const canEdit = !!data?.canEdit;
  const activeList = classes.filter(c => c.status === "Active");
  const needTeacher = activeList.filter(c => c.teachers.length === 0);
  const inactive = classes.filter(c => c.status !== "Active");
  const children = activeList.reduce((n, c) => n + c.students, 0);
  const maxKids = Math.max(1, ...classes.map(c => c.students));

  const views = [
    { id: "all", label: "All classes", list: classes },
    { id: "teacher", label: "Need a teacher", list: needTeacher, warn: needTeacher.length > 0 },
    { id: "inactive", label: "Inactive", list: inactive },
  ];
  const q = search.trim().toLowerCase();
  const rows = (views.find(v => v.id === view)?.list || classes)
    .filter(c => !q || [c.name, c.code, c.ageGroup].some(f => (f || "").toLowerCase().includes(q)));
  const open = classes.find(c => c.id === openId) || null;

  const summary = !data ? "" : [
    plural(activeList.length, "class", "classes"),
    plural(children, "child", "children"),
    activeList.length === 0 ? "" : needTeacher.length === 0 ? "every class has a teacher"
      : needTeacher.length === activeList.length ? "none has a teacher yet" : `${needTeacher.length} without a teacher`,
  ].filter(Boolean).join(" · ");

  const save = async form => {
    try {
      if (drawer.cls) {
        const r = await classService.update(drawer.cls.id, form);
        show(r.renamed ? `Renamed to ${form.name} everywhere.` : `${form.name} saved.`);
      } else {
        const r = await classService.create(form);
        setOpenId(r.class.id);
        show(r.linked ? `${form.name} added, with ${plural(r.linked, "child", "children")}.` : `${form.name} added.`);
      }
      setDrawer(null);
      await load();
      return "";
    } catch (e) { return classError(e); }
  };

  const toggle = async cls => {
    const status = cls.status === "Active" ? "Inactive" : "Active";
    try {
      await classService.update(cls.id, { name: cls.name, code: cls.code, ageGroup: cls.ageGroup, description: cls.description, status });
      show(status === "Active" ? `${cls.name} is active again.` : `${cls.name} marked inactive. It leaves the class pickers.`);
      await load();
    } catch (e) { show(classError(e), true); }
  };

  const remove = async () => {
    const cls = confirm;
    setBusy(true);
    try {
      await classService.remove(cls.id);
      setConfirm(null);
      if (openId === cls.id) setOpenId("");
      show(`${cls.name} deleted.`);
      await load();
    } catch (e) {
      setConfirm(null);
      show(classError(e), true);
    } finally { setBusy(false); }
  };

  const nextStep = c => {
    if (!canEdit) return { label: "Open", go: () => setOpenId(c.id) };
    if (c.status !== "Active") return { label: "Open", go: () => setOpenId(c.id) };
    if (c.teachers.length === 0) return { label: "Assign teacher", primary: true, go: () => navigate(`/academics/teacher-allocation?assign=${encodeURIComponent(c.id)}`) };
    if (c.students === 0) return { label: "Move children", primary: true, go: () => navigate("/academics/student-allocation") };
    return { label: "Open", go: () => setOpenId(c.id) };
  };

  const exportCsv = () => {
    const cell = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Class", "Code", "Ages", "Status", "Children", "Teachers", "Batches", "Room", "Timetable"].map(cell).join(",")];
    for (const c of classes) {
      lines.push([c.name, c.code, c.ageGroup, c.status, c.students,
        c.teachers.map(t => `${t.name}${t.role === "lead" ? "" : " (assistant)"}`).join("; "),
        c.batchList.map(b => b.name).join("; ") || "Whole day", c.roomName, c.hasTimetable ? "Yes" : "No"].map(cell).join(","));
    }
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `classes-${new Date().toISOString().slice(0, 10)}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="cl">
      <div className="cl-head">
        <h1>Classes</h1>
        <span className="cl-sub">{summary}</span>
        {classes.length > 0 && <button type="button" className="cl-btn" onClick={exportCsv}>Export</button>}
        {canEdit && <button type="button" className="cl-btn cl-btn--y" onClick={() => setDrawer({ cls: null })}>＋ Add class</button>}
      </div>

      {loadError && (
        <div className="cl-error" role="alert">{loadError}<button type="button" className="cl-btn cl-btn--sm" onClick={load}>Try again</button></div>
      )}

      {canEdit && notSetUp.length > 0 && (
        <div className="cl-notice">
          <span style={{ flex: 1 }}>Some children carry a class that is not set up yet: {notSetUp.map(n => <b key={n.name}>{n.name} ({n.students}) </b>)}</span>
          {notSetUp.slice(0, 3).map(n => (
            <button key={n.name} type="button" className="cl-btn cl-btn--sm" onClick={() => setDrawer({ cls: null, preset: n.name })}>Create {n.name}</button>
          ))}
        </div>
      )}

      <div className="cl-views" role="group" aria-label="Show">
        {views.map(v => (
          <button key={v.id} type="button" className={`cl-view ${v.warn ? "cl-view--warn" : ""}`} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
            <b>{data ? v.list.length : "–"}</b><span>{v.label}</span>
          </button>
        ))}
      </div>

      <div className={`cl-cols ${open ? "cl-cols--open" : ""}`}>
        <div>
          {classes.length > 6 && (
            <input className="cl-search" type="search" placeholder="Find a class" aria-label="Find a class" value={search} onChange={e => setSearch(e.target.value)} />
          )}
          <div className="cl-card">
            <div className="cl-th" aria-hidden="true">
              <span className="cl-th-class">Class</span><span>Children</span><span>Teachers</span><span className="cl-th-batches">Batches</span><span /><span />
            </div>
            {!data && !loadError && <div className="cl-empty">Loading classes…</div>}
            {data && rows.length === 0 && (
              <div className="cl-empty">
                {classes.length === 0 ? (canEdit ? "No classes yet. Add your first class to start placing children." : "No classes have been set up yet.")
                  : view === "teacher" ? "Every active class has a teacher." : view === "inactive" ? "No inactive classes." : "No class matches."}
              </div>
            )}
            {rows.map(c => {
              const step = nextStep(c);
              return (
                <div key={c.id} className={`cl-row ${c.id === openId ? "cl-row--open" : ""} ${c.status !== "Active" ? "cl-row--off" : ""}`}
                  onClick={() => setOpenId(id => (id === c.id ? "" : c.id))}>
                  <span className="cl-dot" style={{ background: colourOf(c.name) }}>{c.name[0]?.toUpperCase()}</span>
                  <div style={{ minWidth: 0 }}>
                    <button type="button" className="cl-name" aria-expanded={c.id === openId}
                      onClick={e => { e.stopPropagation(); setOpenId(id => (id === c.id ? "" : c.id)); }}>{c.name}</button>
                    <span className="cl-soft">{[c.ageGroup, c.status !== "Active" ? "Inactive" : ""].filter(Boolean).join(" · ") || "\u00a0"}</span>
                  </div>
                  <div className="cl-kids">
                    <b>{c.students}</b> <span>{c.students === 1 ? "child" : "children"}</span>
                    <i className="cl-bar"><i style={{ width: `${Math.round((c.students / maxKids) * 100)}%` }} /></i>
                  </div>
                  <div className="cl-teachers">
                    {c.teachers.length
                      ? c.teachers.map(t => t.role === "lead" ? t.name : `${t.name} (asst.)`).join(", ")
                      : c.status === "Active" ? <span className="cl-pill cl-pill--warn">No teacher yet</span> : <span className="cl-pill cl-pill--grey">—</span>}
                  </div>
                  <div className="cl-batches">{c.batchList.length ? plural(c.batchList.length, "batch", "batches") : "Whole day"}</div>
                  <button type="button" className={`cl-btn cl-btn--sm ${step.primary ? "cl-btn--y" : ""}`} onClick={e => { e.stopPropagation(); step.go(); }}>{step.label}</button>
                  {canEdit ? <MoreMenu cls={c} onEdit={cls => setDrawer({ cls })} onToggle={toggle} onDelete={setConfirm} /> : <span />}
                </div>
              );
            })}
          </div>
          {!open && rows.length > 0 && <p className="cl-hint">Click a class to see its children, teachers and what is left to set up.</p>}
        </div>

        {open && (
          <ClassPanel cls={open} canEdit={canEdit} onClose={() => setOpenId("")}
            onEdit={cls => setDrawer({ cls })} onToggle={toggle} onDelete={setConfirm} />
        )}
      </div>

      {drawer && (
        <ClassDrawer key={drawer.cls?.id || `new-${drawer.preset || ""}`} cls={drawer.cls} preset={drawer.preset}
          classes={classes} notSetUp={notSetUp} onSave={save} onClose={() => setDrawer(null)} />
      )}

      {confirm && (
        <>
          <div className="cl-dim" onClick={() => !busy && setConfirm(null)} />
          <div className="cl-confirm" role="alertdialog" aria-modal="true" aria-label={`Delete ${confirm.name}`}>
            <h2>Delete {confirm.name}?</h2>
            <p>
              {confirm.students || confirm.teachers.length || confirm.batchList.length
                ? `It still has ${[confirm.students ? plural(confirm.students, "child", "children") : "", confirm.teachers.length ? plural(confirm.teachers.length, "teacher", "teachers") : "", confirm.batchList.length ? plural(confirm.batchList.length, "batch", "batches") : ""].filter(Boolean).join(", ")}, so it cannot be deleted. Mark it inactive instead, or move them first.`
                : "It is not used anywhere. This cannot be undone."}
            </p>
            <div className="cl-foot">
              <button type="button" className="cl-btn" onClick={() => setConfirm(null)} disabled={busy}>Cancel</button>
              {confirm.students || confirm.teachers.length || confirm.batchList.length ? (
                confirm.status === "Active" && <button type="button" className="cl-btn cl-btn--y" onClick={() => { const c = confirm; setConfirm(null); toggle(c); }}>Mark inactive</button>
              ) : (
                <button type="button" className="cl-btn cl-btn--danger" onClick={remove} disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
              )}
            </div>
          </div>
        </>
      )}

      {toast && <div className={`cl-toast ${toast.bad ? "cl-toast--bad" : ""}`} role="status">{toast.msg}</div>}
    </div>
  );
}
