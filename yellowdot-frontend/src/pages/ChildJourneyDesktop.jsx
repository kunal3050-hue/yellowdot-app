// ─────────────────────────────────────────────────────────────────────────────
// Child Journey — staff desktop (redesign approved 2026-12-31)
//
// · Counts live only in the tabs; one "+ Add" menu.
// · Left rail: children with entries in the last 30 days, fewest first, so a
//   child nobody has documented is at the top. Click to see only that child.
// · A photo/video upload tagged to several children is ONE card (mediaBatchId),
//   not one per child. The feed is grouped by day.
// · Clicking a card opens a side panel: full-size media, caption, children,
//   download, and the only Delete on the page (file / child / whole upload).
// The phone keeps its own screen (PhoneRecords in ChildJourney.jsx).
// ─────────────────────────────────────────────────────────────────────────────

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  getEntries, deleteEntry, updateEntry, updateMediaBatch, deleteMediaBatch,
} from "../services/journeyService";
import { getStudents } from "../services/studentService";
import { currentAcademicYear } from "../utils/academicYear";
import ChildFace from "../components/ui/ChildFace";

const C = {
  ink: "var(--yd-charcoal)", soft: "var(--yd-text-soft)", muted: "var(--yd-text-muted)",
  yellow: "var(--yd-yellow)", yellowDark: "var(--yd-yellow-dark)", pale: "var(--yd-yellow-light)",
  line: "rgba(139,125,101,.16)",
};

const TABS = [
  { key: "all",          label: "All" },
  { key: "memories",     label: "Photos & videos", emoji: "📸" },
  { key: "observations", label: "Observations",    emoji: "📝" },
  { key: "artwork",      label: "Artwork",         emoji: "🎨" },
  { key: "milestones",   label: "Milestones",      emoji: "⭐" },
];

const KIND_TAB = {
  photo: "memories", video: "memories", "event-highlight": "memories",
  observation: "observations", artwork: "artwork", milestone: "milestones", achievement: "milestones",
};

const KIND_META = {
  observation:      { emoji: "📝", label: "Observation",    bg: "#EEF2FF", text: "#3730A3" },
  photo:            { emoji: "📸", label: "Photo",          bg: "#FFF7ED", text: "#9A3412" },
  video:            { emoji: "🎬", label: "Video",          bg: "#FFF7ED", text: "#9A3412" },
  artwork:          { emoji: "🎨", label: "Artwork",        bg: "#FDF4FF", text: "#6B21A8" },
  milestone:        { emoji: "⭐", label: "Milestone",      bg: "#FFFBEB", text: "#92400E" },
  achievement:      { emoji: "🏆", label: "Achievement",    bg: "#FFFBEB", text: "#92400E" },
  "event-highlight":{ emoji: "🎉", label: "Special moment", bg: "#F0FDF4", text: "#14532D" },
};

const DOMAIN_LABELS = {
  social: "Social", emotional: "Emotional", communication: "Communication",
  creativity: "Creativity", leadership: "Leadership", confidence: "Confidence",
  fine_motor: "Fine motor", gross_motor: "Gross motor",
};
const ARTWORK_LABELS = { drawing: "Drawing", worksheet: "Worksheet", craft: "Craft", project: "Project", coloring: "Colouring" };

const ADD_CHOICES = [
  { path: "/child-journey/media",     emoji: "📸", label: "Photos & videos", hint: "Several children at once" },
  { path: "/child-journey/observe",   emoji: "📝", label: "Observation" },
  { path: "/child-journey/artwork",   emoji: "🎨", label: "Artwork" },
  { path: "/child-journey/milestone", emoji: "⭐", label: "Milestone" },
];

const RECENT_DAYS = 30;

const sid    = s => s.studentId || s.Student_ID || "";
const sname  = s => s.studentName || s.Student_Name || sid(s);
const sclass = s => s.class || s.Class || "";
const sphoto = s => s.Profile_Image || s.photoUrl || "";

function localISO(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function daysAgoISO(n) { const d = new Date(); d.setDate(d.getDate() - n); return localISO(d); }

function dayHeading(iso) {
  if (!iso) return "UNDATED";
  const d = new Date(`${iso}T00:00:00`);
  const label = d.toLocaleDateString("en-IN", {
    weekday: "short", day: "numeric", month: "short",
    ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }),
  }).toUpperCase();
  if (iso === localISO()) return `TODAY · ${label}`;
  if (iso === daysAgoISO(1)) return `YESTERDAY · ${label}`;
  return label;
}

const FACE_COLOURS = ["#92400E", "#059669", "#4338CA", "#0891B2", "#DC2626", "#7C3AED"];
function Face({ name = "?", photo, size = 28 }) {
  const bg = FACE_COLOURS[(name.charCodeAt(0) || 0) % FACE_COLOURS.length];
  return (
    <span className="cjd-face" style={{ width: size, height: size, fontSize: size * 0.42, background: bg }}>
      <ChildFace photo={photo}>{name[0]?.toUpperCase() || "?"}</ChildFace>
    </span>
  );
}

function KindTag({ kind, children }) {
  const k = KIND_META[kind] || KIND_META.observation;
  return <span className="cjd-kind" style={{ background: k.bg, color: k.text }}>{children || `${k.emoji} ${k.label}`}</span>;
}

/** Entries → feed items. A group upload becomes one item with its files and children. */
function buildItems(entries) {
  const batches = new Map();
  const items = [];
  for (const e of entries) {
    if (e.mediaBatchId && (e.kind === "photo" || e.kind === "video")) {
      let b = batches.get(e.mediaBatchId);
      if (!b) {
        b = { type: "batch", id: e.mediaBatchId, tab: "memories", date: e.date, createdAt: e.createdAt,
              caption: e.caption, visibility: e.visibility, entries: [], files: [], studentIds: [] };
        batches.set(e.mediaBatchId, b);
        items.push(b);
      }
      b.entries.push(e);
      if (!b.files.some(f => f.mediaUrl === e.mediaUrl)) {
        b.files.push({ kind: e.kind, mediaUrl: e.mediaUrl, thumbnailUrl: e.thumbnailUrl, durationSec: e.durationSec });
      }
      if (!b.studentIds.includes(e.studentId)) b.studentIds.push(e.studentId);
    } else {
      items.push({ type: "entry", id: e.id, tab: KIND_TAB[e.kind] || "observations", date: e.date,
                   createdAt: e.createdAt, entry: e, studentIds: [e.studentId] });
    }
  }
  items.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
  return items;
}

/** Media of an item, for the viewer: batch files, or a single photo/video/artwork. */
function mediaOf(item) {
  if (item.type === "batch") return item.files;
  const e = item.entry;
  return e.mediaUrl ? [{ kind: e.kind === "video" ? "video" : "photo", mediaUrl: e.mediaUrl, thumbnailUrl: e.thumbnailUrl }] : [];
}

const fmtSec = n => `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}`;

function Thumb({ file, onClick, className = "cjd-ph" }) {
  return (
    <button type="button" className={className} onClick={onClick}>
      {file.kind === "video"
        ? (file.thumbnailUrl ? <img src={file.thumbnailUrl} alt="" /> : <video src={file.mediaUrl} muted preload="metadata" />)
        : <img src={file.thumbnailUrl || file.mediaUrl} alt="" loading="lazy" />}
      {file.kind === "video" && <span className="cjd-v">▶{file.durationSec ? ` ${fmtSec(file.durationSec)}` : ""}</span>}
    </button>
  );
}

// ── Feed cards ────────────────────────────────────────────────────────────────
function BatchCard({ item, studentsById, onOpen }) {
  const photos = item.files.filter(f => f.kind === "photo").length;
  const videos = item.files.length - photos;
  const summary = [photos && `${photos} photo${photos > 1 ? "s" : ""}`, videos && `${videos} video${videos > 1 ? "s" : ""}`].filter(Boolean).join(" · ");
  const kids = item.studentIds.map(id => studentsById.get(id)).filter(Boolean);
  const classes = [...new Set(kids.map(sclass).filter(Boolean))];
  const shown = item.files.slice(0, 4);
  return (
    <div className="cjd-card cjd-wide" role="button" tabIndex={0} onClick={() => onOpen(item, 0)}
      onKeyDown={e => e.key === "Enter" && onOpen(item, 0)}>
      <div className="cjd-row">
        <KindTag kind="photo">📸 {summary}</KindTag>
        <span className="cjd-title">{item.caption || "Photos & videos"}</span>
        <span className="cjd-faces">
          {item.studentIds.slice(0, 5).map(id => {
            const s = studentsById.get(id);
            const name = s ? sname(s) : item.entries.find(e => e.studentId === id)?.studentName || "?";
            return <Face key={id} name={name} photo={s && sphoto(s)} size={24} />;
          })}
        </span>
        <span className="cjd-meta">
          {item.studentIds.length} {item.studentIds.length === 1 ? "child" : "children"}
          {classes.length === 1 && ` · ${classes[0]}`}
          {item.visibility === "staff_only" && " · Staff only"}
        </span>
      </div>
      <div className="cjd-gal">
        {shown.map((f, i) => (
          <div key={f.mediaUrl} style={{ position: "relative" }}>
            <Thumb file={f} onClick={ev => { ev.stopPropagation(); onOpen(item, i); }} />
            {i === 3 && item.files.length > 4 && <span className="cjd-moreph">+{item.files.length - 4}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function EntryCard({ item, studentsById, onOpen }) {
  const e = item.entry;
  const s = studentsById.get(e.studentId);
  const media = mediaOf(item);
  const stars = e.level ? "★".repeat(e.level) + "☆".repeat(Math.max(0, 5 - e.level)) : "";
  return (
    <div className="cjd-card" role="button" tabIndex={0} onClick={() => onOpen(item, 0)}
      onKeyDown={ev => ev.key === "Enter" && onOpen(item, 0)}>
      <div className="cjd-row">
        <Face name={e.studentName || (s && sname(s)) || "?"} photo={s && sphoto(s)} />
        <span className="cjd-title">{e.studentName || (s && sname(s)) || "Student"}</span>
        <span style={{ marginLeft: "auto" }}><KindTag kind={e.kind} /></span>
      </div>
      {e.kind === "observation" && (
        <>
          <div className="cjd-dom">{DOMAIN_LABELS[e.domain] || e.domain}{stars && <span> · {stars}</span>}</div>
          <p className="cjd-text cjd-clamp">{e.observationText}</p>
        </>
      )}
      {(e.kind === "milestone" || e.kind === "achievement") && (
        <>
          <p className="cjd-text" style={{ fontWeight: 700, color: "#78350F" }}>⭐ {e.milestoneTitle || e.caption}</p>
          {e.autoDetected && <div className="cjd-meta">Added automatically</div>}
        </>
      )}
      {e.kind === "artwork" && (
        <div className="cjd-row" style={{ marginTop: 10, alignItems: "flex-start" }}>
          {media[0] && <div style={{ width: 120, flexShrink: 0 }}><Thumb file={media[0]} onClick={ev => { ev.stopPropagation(); onOpen(item, 0); }} /></div>}
          <div>
            <div className="cjd-title" style={{ fontSize: 13 }}>{e.artworkTitle || "Artwork"}</div>
            {e.artworkCategory && <div className="cjd-meta">{ARTWORK_LABELS[e.artworkCategory] || e.artworkCategory}</div>}
          </div>
        </div>
      )}
      {(e.kind === "photo" || e.kind === "video" || e.kind === "event-highlight") && media[0] && (
        <div style={{ marginTop: 10, maxWidth: 260 }}><Thumb file={media[0]} onClick={ev => { ev.stopPropagation(); onOpen(item, 0); }} /></div>
      )}
      {e.caption && e.kind !== "milestone" && e.kind !== "achievement" && <p className="cjd-text cjd-clamp">{e.caption}</p>}
      {e.visibility === "staff_only" && <div className="cjd-meta" style={{ marginTop: 6 }}>Staff only</div>}
    </div>
  );
}

// ── Side panel ────────────────────────────────────────────────────────────────
function Panel({ item, start, studentsById, onClose, onChanged }) {
  const media = mediaOf(item);
  const [idx, setIdx] = useState(Math.min(start, Math.max(0, media.length - 1)));
  const isBatch = item.type === "batch";
  const e = item.entry;
  const captionEditable = isBatch || (e && ["photo", "video", "artwork", "event-highlight"].includes(e.kind));
  const startCaption = isBatch ? item.caption || "" : e?.caption || "";
  const [caption, setCaption] = useState(startCaption);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [del, setDel] = useState(null);         // null | { what, label }
  const [pickChild, setPickChild] = useState(false);

  useEffect(() => {
    function onKey(ev) {
      if (ev.target.tagName === "TEXTAREA") return;
      if (ev.key === "Escape") onClose();
      if (ev.key === "ArrowRight") setIdx(i => Math.min(media.length - 1, i + 1));
      if (ev.key === "ArrowLeft")  setIdx(i => Math.max(0, i - 1));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [media.length, onClose]);

  const file = media[idx];
  const kids = item.studentIds.map(id => ({ id, s: studentsById.get(id), name: studentsById.get(id) ? sname(studentsById.get(id)) : (item.entries || [e]).find(x => x.studentId === id)?.studentName || id }));

  async function saveCaption() {
    setBusy(true); setMsg(null);
    try {
      if (isBatch) await updateMediaBatch(item.id, { caption: caption.trim() });
      else await updateEntry(e.id, { caption: caption.trim() });
      setMsg({ ok: true, text: "Caption saved." });
      onChanged({ keepOpen: true });
    } catch (err) {
      setMsg({ ok: false, text: err.response?.data?.error || "Could not save the caption." });
    } finally { setBusy(false); }
  }

  async function confirmDelete() {
    setBusy(true); setMsg(null);
    try {
      if (!isBatch) await deleteEntry(e.id);
      else if (del.what === "file") await deleteMediaBatch(item.id, { mediaUrl: file.mediaUrl });
      else if (del.what === "child") await deleteMediaBatch(item.id, { studentId: del.studentId });
      else await deleteMediaBatch(item.id, {});
      const gone = !isBatch || del.what === "all"
        || (del.what === "file" && media.length === 1)
        || (del.what === "child" && item.studentIds.length === 1);
      setDel(null);
      onChanged({ keepOpen: !gone, deletedFile: del.what === "file" });
      if (del.what === "file") setIdx(i => Math.max(0, i - 1));
    } catch (err) {
      setMsg({ ok: false, text: err.response?.data?.error || "Could not delete." });
    } finally { setBusy(false); }
  }

  const fileWord = file?.kind === "video" ? "video" : "photo";
  const kindLabel = isBatch
    ? `📸 ${file?.kind === "video" ? "Video" : "Photo"} ${idx + 1} of ${media.length}`
    : `${(KIND_META[e.kind] || KIND_META.observation).emoji} ${(KIND_META[e.kind] || KIND_META.observation).label}`;
  const dateText = item.date ? new Date(`${item.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";
  const stars = e?.level ? "★".repeat(e.level) + "☆".repeat(Math.max(0, 5 - e.level)) : "";

  return (
    <>
      <div className="cjd-scrim" onClick={onClose} />
      <aside className="cjd-panel" role="dialog" aria-label="Journey entry">
        <div className="cjd-row">
          <KindTag kind={isBatch ? "photo" : e.kind}>{kindLabel}</KindTag>
          <span className="cjd-meta">{dateText}</span>
          <button type="button" className="cjd-x" aria-label="Close" onClick={onClose}>✕</button>
        </div>

        {file && (
          <div className="cjd-viewer">
            {file.kind === "video"
              ? <video key={file.mediaUrl} src={file.mediaUrl} poster={file.thumbnailUrl || undefined} controls playsInline />
              : <img key={file.mediaUrl} src={file.mediaUrl} alt="" />}
            {idx > 0 && <button type="button" className="cjd-arrow" style={{ left: 10 }} aria-label="Previous" onClick={() => setIdx(idx - 1)}>‹</button>}
            {idx < media.length - 1 && <button type="button" className="cjd-arrow" style={{ right: 10 }} aria-label="Next" onClick={() => setIdx(idx + 1)}>›</button>}
          </div>
        )}
        {media.length > 1 && (
          <div className="cjd-strip">
            {media.map((f, i) => (
              <div key={f.mediaUrl} className={i === idx ? "on" : ""}><Thumb file={f} onClick={() => setIdx(i)} /></div>
            ))}
          </div>
        )}

        {e?.kind === "observation" && (
          <div>
            <div className="cjd-label">{DOMAIN_LABELS[e.domain] || e.domain}{stars && ` · ${stars}`}</div>
            <p className="cjd-text" style={{ fontSize: 14 }}>{e.observationText}</p>
          </div>
        )}
        {(e?.kind === "milestone" || e?.kind === "achievement") && (
          <div>
            <p className="cjd-text" style={{ fontSize: 16, fontWeight: 800, color: "#78350F" }}>⭐ {e.milestoneTitle || e.caption}</p>
            {e.momentNote && <p className="cjd-text">{e.momentNote}</p>}
            {e.autoDetected && <div className="cjd-meta">Added automatically</div>}
          </div>
        )}
        {e?.kind === "artwork" && (e.artworkTitle || e.artworkCategory) && (
          <div className="cjd-text" style={{ fontWeight: 700 }}>
            {e.artworkTitle}{e.artworkCategory && <span className="cjd-meta"> · {ARTWORK_LABELS[e.artworkCategory] || e.artworkCategory}</span>}
          </div>
        )}

        {captionEditable && (
          <div>
            <div className="cjd-label">Caption · {item.visibility === "staff_only" || e?.visibility === "staff_only" ? "staff only" : "parents see this"}</div>
            <textarea className="cjd-input" rows={2} maxLength={500} value={caption} onChange={ev => setCaption(ev.target.value)} />
          </div>
        )}

        <div>
          <div className="cjd-label">{isBatch ? `In this · ${kids.length} ${kids.length === 1 ? "child" : "children"}` : "Child"}</div>
          <div className="cjd-chips">
            {kids.map(k => (
              <button key={k.id} type="button" className={`cjd-chip${pickChild ? " pick" : ""}`} disabled={!pickChild}
                onClick={() => { setPickChild(false); setDel({ what: "child", studentId: k.id, label: `Remove ${k.name} from this upload? Their family will no longer see these ${media.length} file${media.length > 1 ? "s" : ""}.` }); }}>
                <Face name={k.name} photo={k.s && sphoto(k.s)} size={22} />{k.name}
              </button>
            ))}
          </div>
          {pickChild && <div className="cjd-meta" style={{ marginTop: 6 }}>Click the child to remove. <button type="button" className="cjd-link" onClick={() => setPickChild(false)}>Cancel</button></div>}
        </div>

        {msg && <div className={msg.ok ? "cjd-ok" : "cjd-err"}>{msg.text}</div>}

        {del && (
          <div className="cjd-confirm">
            <div>{del.label} This cannot be undone.</div>
            <div className="cjd-row" style={{ marginTop: 10, justifyContent: "flex-end" }}>
              <button type="button" className="cjd-btn-ghost" onClick={() => setDel(null)} disabled={busy}>Cancel</button>
              <button type="button" className="cjd-btn-danger" onClick={confirmDelete} disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
            </div>
          </div>
        )}

        <div className="cjd-row cjd-foot">
          {captionEditable && (
            <button type="button" className="cjd-btn" onClick={saveCaption} disabled={busy || caption.trim() === startCaption.trim()}>
              Save caption
            </button>
          )}
          {file && <a className="cjd-link" href={file.mediaUrl} target="_blank" rel="noopener noreferrer" download>⬇ Download</a>}
          <span style={{ marginLeft: "auto" }}>
            <select className="cjd-del" value="" disabled={busy}
              onChange={ev => {
                const v = ev.target.value;
                if (v === "file")  setDel({ what: "file", label: `Delete this ${fileWord} for all ${kids.length} ${kids.length === 1 ? "child" : "children"}?` });
                if (v === "child") setPickChild(true);
                if (v === "all")   setDel({ what: "all", label: isBatch ? `Delete the whole upload (${media.length} file${media.length > 1 ? "s" : ""}, ${kids.length} ${kids.length === 1 ? "child" : "children"})?` : "Delete this entry?" });
              }}>
              <option value="">Delete…</option>
              {isBatch && media.length > 1 && <option value="file">This {fileWord} only</option>}
              {isBatch && kids.length > 1 && <option value="child">Remove one child…</option>}
              <option value="all">{isBatch ? "Whole upload" : "Delete this entry"}</option>
            </select>
          </span>
        </div>
      </aside>
    </>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function ChildJourneyDesktop() {
  const navigate = useNavigate();
  const [entries, setEntries]   = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState(null);
  const [year, setYear]         = useState(currentAcademicYear());
  const [tab, setTab]           = useState("all");
  const [child, setChild]       = useState("");
  const [klass, setKlass]       = useState("");
  const [search, setSearch]     = useState("");
  const [addOpen, setAddOpen]   = useState(false);
  const [open, setOpen]         = useState(null);   // { id, start }
  const addRef = useRef(null);

  useEffect(() => {
    getStudents()
      .then(list => setStudents(list.filter(s => (s.status || "Active") === "Active")))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      const { entries: list } = await getEntries({ academicYear: year || undefined, limit: 5000 });
      setEntries(list || []);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }, [year]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!addOpen) return undefined;
    const close = ev => { if (addRef.current && !addRef.current.contains(ev.target)) setAddOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [addOpen]);

  const studentsById = useMemo(() => new Map(students.map(s => [sid(s), s])), [students]);
  const classes = useMemo(() => [...new Set(students.map(sclass).filter(Boolean))].sort(), [students]);
  const items = useMemo(() => buildItems(entries), [entries]);

  // Who is in scope: the picked child, else the picked class, else everyone.
  const scoped = useMemo(() => {
    if (child) return items.filter(it => it.studentIds.includes(child));
    if (klass) {
      const inClass = new Set(students.filter(s => sclass(s) === klass).map(sid));
      return items.filter(it => it.studentIds.some(id => inClass.has(id)));
    }
    return items;
  }, [items, child, klass, students]);

  const counts = useMemo(() => {
    const c = { all: scoped.length, memories: 0, observations: 0, artwork: 0, milestones: 0 };
    for (const it of scoped) c[it.tab] = (c[it.tab] || 0) + 1;
    return c;
  }, [scoped]);

  const shown = useMemo(() => (tab === "all" ? scoped : scoped.filter(it => it.tab === tab)), [scoped, tab]);

  const days = useMemo(() => {
    const out = [];
    for (const it of shown) {
      const last = out[out.length - 1];
      if (last && last.date === it.date) last.items.push(it);
      else out.push({ date: it.date, items: [it] });
    }
    return out;
  }, [shown]);

  // Rail: each child's items in the last 30 days, fewest first.
  const rail = useMemo(() => {
    const since = daysAgoISO(RECENT_DAYS);
    const n = new Map();
    for (const it of items) {
      if ((it.date || "") < since) continue;
      for (const id of it.studentIds) n.set(id, (n.get(id) || 0) + 1);
    }
    const q = search.trim().toLowerCase();
    return students
      .filter(s => !klass || sclass(s) === klass)
      .filter(s => !q || sname(s).toLowerCase().includes(q))
      .map(s => ({ s, id: sid(s), n: n.get(sid(s)) || 0 }))
      .sort((a, b) => a.n - b.n || sname(a.s).localeCompare(sname(b.s)));
  }, [items, students, klass, search]);

  const openItem = open && items.find(it => it.id === open.id);
  const pickedChild = child && studentsById.get(child);

  const onChanged = useCallback(async ({ keepOpen }) => {
    await load();
    if (!keepOpen) setOpen(null);
  }, [load]);

  const years = useMemo(() => {
    const cur = currentAcademicYear();
    const y = Number(cur.slice(0, 4));
    return [y - 2, y - 1, y, y + 1].map(v => `${v}-${String((v + 1) % 100).padStart(2, "0")}`);
  }, []);

  return (
    <div>
      <style>{CSS}</style>
      <div className="cjd">
        <div className="cjd-head">
          <div className="yd-page-heading">
            <h1>📖 Child Journey</h1>
            <p>Every child's photos, observations, artwork and milestones.</p>
          </div>
          <div style={{ flex: 1 }} />
          <div className="cjd-tools">
          <input className="cjd-search" type="search" placeholder="🔍 Search a child…" value={search}
            onChange={ev => setSearch(ev.target.value)} aria-label="Search a child" />
          <select className="cjd-sel" value={year} onChange={ev => setYear(ev.target.value)} aria-label="Academic year">
            {years.map(y => <option key={y} value={y}>{y.replace("-", "–")}</option>)}
          </select>
          <div className="cjd-addwrap" ref={addRef}>
            <button type="button" className="cjd-add" aria-haspopup="menu" aria-expanded={addOpen} onClick={() => setAddOpen(o => !o)}>＋ Add ▾</button>
            {addOpen && (
              <div className="cjd-menu" role="menu">
                {ADD_CHOICES.map(c => (
                  <button key={c.path} type="button" role="menuitem" onClick={() => navigate(c.path)}>
                    <span>{c.emoji}</span><span>{c.label}{c.hint && <small>{c.hint}</small>}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          </div>
        </div>

        <div className="cjd-tabs" role="tablist">
          {TABS.map(t => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
              className={`cjd-tab${tab === t.key ? " on" : ""}`} onClick={() => setTab(t.key)}>
              {t.emoji && `${t.emoji} `}{t.label}<b>{loading ? "–" : counts[t.key] || 0}</b>
            </button>
          ))}
        </div>

        <div className="cjd-body">
          <div className="cjd-rail">
            <h3>Children · last {RECENT_DAYS} days</h3>
            <p>Fewest first, so nobody is missed.</p>
            {classes.length > 1 && (
              <select className="cjd-sel" style={{ width: "100%", marginBottom: 8 }} value={klass}
                onChange={ev => { setKlass(ev.target.value); setChild(""); }} aria-label="Class">
                <option value="">All classes</option>
                {classes.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <button type="button" className={`cjd-kid${!child ? " on" : ""}`} onClick={() => setChild("")}>
              <span className="cjd-n">All children</span>
            </button>
            <div className="cjd-kids">
              {rail.map(r => (
                <button key={r.id} type="button" className={`cjd-kid${child === r.id ? " on" : ""}`}
                  onClick={() => setChild(child === r.id ? "" : r.id)}>
                  <Face name={sname(r.s)} photo={sphoto(r.s)} />
                  <span className="cjd-n">{sname(r.s)}<small>{sclass(r.s)}</small></span>
                  {r.n === 0 ? <span className="cjd-zero">None</span> : <span className={`cjd-c${r.n <= 2 ? " warn" : ""}`}>{r.n}</span>}
                </button>
              ))}
              {!rail.length && <div className="cjd-meta" style={{ padding: 8 }}>{students.length ? "No child matches." : "No children loaded."}</div>}
            </div>
          </div>

          <div className="cjd-feed">
            {pickedChild && (
              <div className="cjd-pill">
                <span>Showing <b>{sname(pickedChild)}</b>&rsquo;s journey</span>
                <button type="button" className="cjd-link" onClick={() => setChild("")}>Show everyone</button>
              </div>
            )}
            {error && <div className="cjd-err">{error} <button type="button" className="cjd-link" onClick={load}>Try again</button></div>}
            {loading ? (
              <div className="cjd-empty">Loading journey entries…</div>
            ) : !shown.length ? (
              <div className="cjd-empty">
                <div style={{ fontSize: 34 }}>📖</div>
                <b>{entries.length === 0 ? "No journey entries yet" : pickedChild ? `Nothing here for ${sname(pickedChild)} yet` : "Nothing of this kind yet"}</b>
                <span>{entries.length === 0 ? "Start with a photo from today — one upload can include several children." : "Use + Add to record one."}</span>
                {entries.length === 0 && <button type="button" className="cjd-add" style={{ marginTop: 6 }} onClick={() => navigate("/child-journey/media")}>📸 Add photos &amp; videos</button>}
              </div>
            ) : days.map(d => (
              <section key={d.date || "none"}>
                <div className="cjd-day">{dayHeading(d.date)}</div>
                <div className="cjd-grid">
                  {d.items.map(it => it.type === "batch"
                    ? <BatchCard key={it.id} item={it} studentsById={studentsById} onOpen={(item, start) => setOpen({ id: item.id, start })} />
                    : <EntryCard key={it.id} item={it} studentsById={studentsById} onOpen={(item, start) => setOpen({ id: item.id, start })} />)}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>

      {openItem && (
        <Panel key={`${openItem.id}-${openItem.files?.length || 0}-${openItem.studentIds.length}`} item={openItem} start={open.start}
          studentsById={studentsById} onClose={() => setOpen(null)} onChanged={onChanged} />
      )}
    </div>
  );
}

const CSS = `
.cjd, .cjd *, .cjd-panel, .cjd-panel * { box-sizing: border-box; }
.cjd { padding: 28px 28px 48px; max-width: 1280px; margin: 0 auto; }
.cjd-head { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; flex-wrap: wrap; }
.cjd-head h1 { margin: 0; font-size: 26px; font-weight: 900; color: ${C.ink}; letter-spacing: -0.5px; }
.cjd-head p { margin: 4px 0 0; font-size: 13px; color: ${C.muted}; }
.cjd-search, .cjd-sel, .cjd-input { font: inherit; font-size: 13px; padding: 9px 12px; border: 1px solid ${C.line}; border-radius: 10px; background: #fff; color: ${C.ink}; }
.cjd-tools { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.cjd-search { width: 210px; }
.cjd-sel { font-weight: 600; cursor: pointer; }
.cjd-input { width: 100%; font-size: 14px; resize: vertical; line-height: 1.5; }
.cjd-search:focus, .cjd-sel:focus, .cjd-input:focus { outline: 2px solid var(--yd-yellow); }
.cjd-addwrap { position: relative; }
.cjd-add { background: var(--yd-yellow); color: var(--yd-black, #111); border: none; border-radius: 10px; padding: 10px 16px; font: inherit; font-weight: 800; font-size: 13px; cursor: pointer; }
.cjd-add:hover { background: var(--yd-yellow-dark); }
.cjd-menu { position: absolute; right: 0; top: calc(100% + 6px); background: #fff; border: 1px solid ${C.line}; border-radius: 12px; box-shadow: 0 12px 30px rgba(15,23,42,.14); width: 230px; padding: 6px; z-index: 30; }
.cjd-menu button { display: flex; gap: 10px; align-items: center; width: 100%; padding: 9px 10px; border: none; background: none; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 700; color: ${C.ink}; cursor: pointer; text-align: left; }
.cjd-menu button:hover, .cjd-menu button:focus { background: var(--yd-yellow-light); outline: none; }
.cjd-menu small { display: block; font-weight: 500; font-size: 11px; color: ${C.muted}; }
.cjd-tabs { display: flex; gap: 2px; border-bottom: 1px solid ${C.line}; margin-bottom: 18px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.cjd-tab { padding: 10px 14px; border: none; background: none; font: inherit; font-size: 13px; font-weight: 600; color: ${C.soft}; border-bottom: 3px solid transparent; margin-bottom: -1px; cursor: pointer; white-space: nowrap; }
.cjd-tab b { margin-left: 7px; font-weight: 800; color: ${C.ink}; }
.cjd-tab.on { color: ${C.ink}; border-bottom-color: var(--yd-yellow); }
.cjd-tab:hover { color: ${C.ink}; }
.cjd-body { display: flex; gap: 22px; align-items: flex-start; }
.cjd-rail { width: 270px; flex-shrink: 0; background: #fff; border: 1px solid ${C.line}; border-radius: 14px; padding: 14px; position: sticky; top: 12px; }
.cjd-rail h3 { margin: 0; font-size: 13px; font-weight: 800; color: ${C.ink}; }
.cjd-rail > p { margin: 2px 0 10px; font-size: 11.5px; color: ${C.muted}; }
.cjd-kids { max-height: calc(100vh - 330px); min-height: 120px; overflow-y: auto; margin-top: 2px; }
.cjd-kid { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 6px; border: none; background: none; border-radius: 9px; font: inherit; font-size: 13px; color: ${C.ink}; cursor: pointer; text-align: left; }
.cjd-kid:hover { background: #FAF8F3; }
.cjd-kid.on { background: var(--yd-yellow-light); }
.cjd-n { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cjd-n small { display: block; font-size: 11px; font-weight: 500; color: ${C.muted}; }
.cjd-c { font-size: 12px; font-weight: 700; color: ${C.soft}; }
.cjd-c.warn { color: #B45309; }
.cjd-zero { font-size: 11px; font-weight: 700; color: #B91C1C; background: #FEE2E2; padding: 2px 7px; border-radius: 8px; }
.cjd-face { border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: #fff; font-weight: 800; flex-shrink: 0; overflow: hidden; }
.cjd-feed { flex: 1; min-width: 0; }
.cjd-pill { display: flex; align-items: center; gap: 10px; background: var(--yd-yellow-light); border: 1px solid var(--yd-yellow); border-radius: 10px; padding: 8px 12px; font-size: 13px; margin-bottom: 14px; color: ${C.ink}; }
.cjd-day { display: flex; align-items: center; gap: 10px; font-size: 12px; font-weight: 800; color: ${C.soft}; letter-spacing: .05em; margin: 4px 0 10px; }
.cjd-day::after { content: ""; flex: 1; height: 1px; background: ${C.line}; }
.cjd-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; margin-bottom: 18px; }
.cjd-card { background: #fff; border: 1px solid ${C.line}; border-radius: 14px; padding: 14px; cursor: pointer; transition: box-shadow 100ms, border-color 100ms; min-width: 0; }
.cjd-card:hover, .cjd-card:focus-visible { border-color: var(--yd-yellow); box-shadow: 0 2px 10px rgba(31,26,23,.08); outline: none; }
.cjd-wide { grid-column: 1 / -1; }
.cjd-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.cjd-kind { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 20px; white-space: nowrap; }
.cjd-title { font-size: 14px; font-weight: 700; color: ${C.ink}; }
.cjd-meta { font-size: 12px; color: ${C.muted}; }
.cjd-faces { display: inline-flex; }
.cjd-faces .cjd-face { border: 2px solid #fff; margin-left: -7px; }
.cjd-faces .cjd-face:first-child { margin-left: 0; }
.cjd-gal { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 10px; }
.cjd-ph { display: block; width: 100%; aspect-ratio: 4/3; border: none; padding: 0; border-radius: 10px; overflow: hidden; background: #F3F1EC; position: relative; cursor: pointer; }
.cjd-ph img, .cjd-ph video { width: 100%; height: 100%; object-fit: cover; display: block; }
.cjd-v { position: absolute; left: 7px; bottom: 7px; background: rgba(0,0,0,.6); color: #fff; font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 7px; }
.cjd-moreph { position: absolute; inset: 0; border-radius: 10px; background: rgba(15,23,42,.5); color: #fff; font-size: 20px; font-weight: 800; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.cjd-dom { font-size: 12px; font-weight: 700; color: #4338CA; margin-top: 10px; }
.cjd-text { margin: 8px 0 0; font-size: 13px; color: ${C.soft}; line-height: 1.55; }
.cjd-clamp { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.cjd-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; padding: 60px 20px; background: #fff; border: 1px solid ${C.line}; border-radius: 14px; color: ${C.muted}; font-size: 13px; }
.cjd-empty b { color: ${C.ink}; font-size: 16px; }
.cjd-link { background: none; border: none; padding: 0; font: inherit; font-size: 13px; font-weight: 700; color: ${C.soft}; cursor: pointer; text-decoration: none; }
.cjd-link:hover { color: ${C.ink}; text-decoration: underline; }
.cjd-err { background: #FEE2E2; border: 1px solid #FECACA; color: #991B1B; border-radius: 10px; padding: 9px 12px; font-size: 13px; font-weight: 600; margin-bottom: 12px; }
.cjd-ok { background: #ECFDF5; border: 1px solid #A7F3D0; color: #065F46; border-radius: 10px; padding: 9px 12px; font-size: 13px; font-weight: 600; }
.cjd-scrim { position: fixed; inset: 0; background: rgba(15,23,42,.38); z-index: 900; }
.cjd-panel { position: fixed; top: 0; right: 0; bottom: 0; width: min(580px, 100vw); background: #fff; z-index: 901; box-shadow: -12px 0 40px rgba(0,0,0,.2); padding: 20px 24px; display: flex; flex-direction: column; gap: 14px; overflow-y: auto; }
.cjd-x { margin-left: auto; background: none; border: none; font-size: 20px; color: ${C.muted}; cursor: pointer; padding: 4px 8px; border-radius: 8px; }
.cjd-x:hover { background: #F3F1EC; color: ${C.ink}; }
.cjd-viewer { position: relative; border-radius: 14px; background: #0F172A; min-height: 220px; max-height: 52vh; display: flex; align-items: center; justify-content: center; overflow: hidden; flex-shrink: 0; }
.cjd-viewer img, .cjd-viewer video { max-width: 100%; max-height: 52vh; display: block; }
.cjd-arrow { position: absolute; top: 50%; transform: translateY(-50%); width: 36px; height: 36px; border-radius: 50%; border: none; background: rgba(255,255,255,.92); font-size: 22px; font-weight: 800; cursor: pointer; color: ${C.ink}; }
.cjd-strip { display: flex; gap: 6px; overflow-x: auto; flex-shrink: 0; padding: 3px; }
.cjd-strip > div { width: 72px; flex-shrink: 0; border-radius: 12px; }
.cjd-strip > div.on { outline: 3px solid var(--yd-yellow); }
.cjd-label { font-size: 11.5px; font-weight: 800; color: ${C.soft}; letter-spacing: .04em; text-transform: uppercase; margin-bottom: 6px; }
.cjd-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.cjd-chip { display: inline-flex; align-items: center; gap: 7px; padding: 4px 11px 4px 4px; border: 1px solid ${C.line}; border-radius: 20px; background: #fff; font: inherit; font-size: 13px; font-weight: 600; color: ${C.ink}; }
.cjd-chip:disabled { cursor: default; opacity: 1; }
.cjd-chip.pick { cursor: pointer; border-color: #FCA5A5; }
.cjd-chip.pick:hover { background: #FEF2F2; }
.cjd-confirm { background: #FEF2F2; border: 1px solid #FECACA; border-radius: 12px; padding: 12px 14px; font-size: 13px; color: #7F1D1D; font-weight: 600; }
.cjd-foot { margin-top: auto; padding-top: 6px; }
.cjd-btn { background: var(--yd-yellow); border: none; border-radius: 10px; padding: 10px 16px; font: inherit; font-weight: 800; font-size: 13px; cursor: pointer; }
.cjd-btn:disabled { opacity: .5; cursor: not-allowed; }
.cjd-btn-ghost { background: #fff; border: 1px solid ${C.line}; border-radius: 10px; padding: 8px 14px; font: inherit; font-weight: 700; font-size: 13px; cursor: pointer; }
.cjd-btn-danger { background: #B91C1C; color: #fff; border: none; border-radius: 10px; padding: 8px 14px; font: inherit; font-weight: 800; font-size: 13px; cursor: pointer; }
.cjd-del { font: inherit; font-size: 13px; font-weight: 700; color: #B91C1C; border: 1px solid #FECACA; background: #fff; border-radius: 10px; padding: 8px 10px; cursor: pointer; }
@media (max-width: 1000px) { .cjd-rail { display: none; } }
`;
