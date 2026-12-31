// ─────────────────────────────────────────────────────────────────────────────
// Child Journey — staff phone screen (redesign approved 2026-12-31).
//
// · One big "Add photos & videos" button; More = observation, artwork, milestone.
// · "Nothing in 30 days": faces of children nobody has recorded lately.
// · A photo/video upload tagged to several children is ONE card; feed by day.
// · Tap a card → full-screen viewer (swipe through the upload), caption,
//   children, and the only Delete: this file / one child / whole upload.
// · Tap a face → that child's journey; Add there pre-ticks the child.
// The open child and the open card live in the URL (?child= / ?open=), so the
// phone's Back button closes them.
// ─────────────────────────────────────────────────────────────────────────────

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Camera, ChevronDown, ChevronLeft, Download, X } from "lucide-react";
import {
  getEntries, updateEntry, deleteEntry, updateMediaBatch, deleteMediaBatch,
} from "../services/journeyService";
import { getStudents } from "../services/studentService";
import { currentAcademicYear } from "../utils/academicYear";
import { buildItems, mediaOf } from "../utils/journeyItems";
import { formatDate } from "../i18n/format";
import { labelFor } from "../i18n/values";
import { MobileBarActions } from "../staffMobile/components/MobileBar";
import { Avatar, Chip, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../staffMobile/components/PhoneUI";

const TABS = ["all", "memories", "observations", "artwork", "milestones"];
const RECENT_DAYS = 30;
const DOMAIN_LABELS = {
  social: "Social", emotional: "Emotional", communication: "Communication",
  creativity: "Creativity", leadership: "Leadership", confidence: "Confidence",
  fine_motor: "Fine Motor", gross_motor: "Gross Motor",
};
const ARTWORK_LABELS = { drawing: "Drawing", worksheet: "Worksheet", craft: "Craft", project: "Project", coloring: "Coloring" };
const KIND_CLASS = { observation: "obs", artwork: "art", milestone: "mil", achievement: "mil", photo: "pho", video: "pho", "event-highlight": "pho" };

const sid    = s => s.studentId || s.Student_ID || "";
const sname  = s => s.studentName || s.Student_Name || sid(s);
const sclass = s => s.class || s.Class || "";
const sphoto = s => s.Profile_Image || s.photoUrl || "";

function localISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function daysBetween(fromISO, toISO) {
  return Math.round((new Date(`${toISO}T00:00:00`) - new Date(`${fromISO}T00:00:00`)) / 86400000);
}
const fmtSec = n => `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}`;

function Thumb({ file, more }) {
  const src = file.kind === "video" ? file.thumbnailUrl : file.thumbnailUrl || file.mediaUrl;
  return (
    <span className="cjp-ph">
      {src ? <img src={src} alt="" loading="lazy" /> : <span className="cjp-ph-blank" />}
      {file.kind === "video" && <span className="cjp-v">▶ {file.durationSec ? fmtSec(file.durationSec) : ""}</span>}
      {more > 0 && <span className="cjp-more">+{more}</span>}
    </span>
  );
}

function Faces({ ids, byId, max = 4 }) {
  return (
    <span className="cjp-faces" aria-hidden="true">
      {ids.slice(0, max).map(id => {
        const s = byId.get(id);
        return <Avatar key={id} name={s ? sname(s) : "?"} photo={s && sphoto(s)} />;
      })}
    </span>
  );
}

// ── Viewer: full screen, swipe through the upload, caption, children, delete ─
function Viewer({ item, byId, onClose, onChanged }) {
  const { t } = useTranslation(["staff", "common"]);
  const media = mediaOf(item);
  const isBatch = item.type === "batch";
  const e = item.entry;
  const [idx, setIdx] = useState(0);
  const track = useRef(null);
  const captionEditable = isBatch || (e && ["photo", "video", "artwork", "event-highlight"].includes(e.kind));
  const startCaption = (isBatch ? item.caption : e?.caption) || "";
  const [caption, setCaption] = useState(startCaption);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [choosing, setChoosing] = useState(false);   // the Delete… choices
  const [pickChild, setPickChild] = useState(false);
  const [del, setDel] = useState(null);              // { what, studentId?, text }

  useEffect(() => {
    const onKey = ev => { if (ev.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const file = media[idx];
  const kids = item.studentIds.map(id => {
    const s = byId.get(id);
    const name = s ? sname(s) : (item.entries || [e]).find(x => x?.studentId === id)?.studentName || id;
    return { id, s, name };
  });
  const staffOnly = (isBatch ? item.visibility : e?.visibility) === "staff_only";
  const dateText = item.date ? formatDate(`${item.date}T00:00:00`, { weekday: "short", day: "numeric", month: "short" }) : "";
  const stars = e?.level ? "★".repeat(e.level) + "☆".repeat(Math.max(0, 5 - e.level)) : "";

  function onScroll() {
    const el = track.current;
    if (el && el.clientWidth) setIdx(Math.round(el.scrollLeft / el.clientWidth));
  }

  async function saveCaption() {
    setBusy(true); setMsg(null);
    try {
      if (isBatch) await updateMediaBatch(item.id, { caption: caption.trim() });
      else await updateEntry(e.id, { caption: caption.trim() });
      setMsg({ ok: true, text: t("journeyPhone.saved") });
      onChanged(false);
    } catch (err) {
      setMsg({ ok: false, text: err.response?.data?.error || t("journeyPhone.saveFailed") });
    } finally { setBusy(false); }
  }

  function ask(what, extra = {}) {
    setChoosing(false);
    const childrenText = t("journeyPhone.children", { count: kids.length });
    const text = !isBatch ? t("journey.deleteConfirm")
      : what === "file" ? t(file?.kind === "video" ? "journeyPhone.confirmVideo" : "journeyPhone.confirmPhoto")
      : what === "child" ? t("journeyPhone.confirmChild", { name: extra.name })
      : t("journeyPhone.confirmAll", { children: childrenText });
    setDel({ what, ...extra, text });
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
        || (del.what === "child" && kids.length === 1);
      if (del.what === "file") {
        const next = Math.max(0, idx - 1);
        setIdx(next);
        track.current?.scrollTo({ left: next * track.current.clientWidth });
      }
      setDel(null);
      onChanged(gone);
    } catch (err) {
      setMsg({ ok: false, text: err.response?.data?.error || t("journeyPhone.deleteFailed") });
    } finally { setBusy(false); }
  }

  return createPortal(
    <div className="cjp-viewer" role="dialog" aria-modal="true" aria-label={t("modules.child_journey", { defaultValue: "Child Journey" })}>
      <div className="cjp-vhead">
        <button type="button" className="cjp-vx" onClick={onClose} aria-label={t("common:actions.close")}><X size={22} /></button>
        <span>{media.length > 1 ? `${t("journeyPhone.of", { n: idx + 1, total: media.length })} · ` : ""}{dateText}</span>
      </div>

      {media.length > 0 && (
        <>
          <div className="cjp-track" ref={track} onScroll={onScroll}>
            {media.map(f => (
              <div key={f.mediaUrl} className="cjp-slide">
                {f.kind === "video"
                  ? <video src={f.mediaUrl} poster={f.thumbnailUrl || undefined} controls playsInline preload="metadata" />
                  : <img src={f.mediaUrl} alt="" />}
              </div>
            ))}
          </div>
          {media.length > 1 && (
            <div className="cjp-dots" aria-hidden="true">{media.map((f, i) => <span key={f.mediaUrl} className={i === idx ? "on" : ""} />)}</div>
          )}
        </>
      )}

      <div className="cjp-vsheet">
        {e?.kind === "observation" && (
          <div>
            <div className="cjp-label">{labelFor("domain", e.domain, DOMAIN_LABELS[e.domain] || e.domain)}{stars && ` · ${stars}`}</div>
            <p className="cjp-text">{e.observationText}</p>
          </div>
        )}
        {(e?.kind === "milestone" || e?.kind === "achievement") && (
          <div>
            <p className="cjp-text cjp-mil">⭐ {e.milestoneTitle || e.caption}</p>
            {e.momentNote && <p className="cjp-text">{e.momentNote}</p>}
            {e.autoDetected && <div className="cjp-soft">{t("journeyPhone.auto")}</div>}
          </div>
        )}
        {e?.kind === "artwork" && (e.artworkTitle || e.artworkCategory) && (
          <p className="cjp-text"><b>{e.artworkTitle}</b>{e.artworkCategory && <span className="cjp-soft"> · {labelFor("artwork", e.artworkCategory, ARTWORK_LABELS[e.artworkCategory])}</span>}</p>
        )}

        {captionEditable && (
          <div>
            <div className="cjp-label">{t(staffOnly ? "journeyPhone.captionStaff" : "journeyPhone.captionParents")}</div>
            <textarea className="cjp-input" rows={2} maxLength={500} value={caption} onChange={ev => setCaption(ev.target.value)} />
          </div>
        )}

        <div>
          <div className="cjp-label">{isBatch ? t("journeyPhone.inThis", { children: t("journeyPhone.children", { count: kids.length }) }) : t("journey.student")}</div>
          <div className="cjp-kids">
            {kids.map(k => (
              <button key={k.id} type="button" className={`cjp-kid${pickChild ? " pick" : ""}`} disabled={!pickChild}
                onClick={() => { setPickChild(false); ask("child", { studentId: k.id, name: k.name }); }}>
                <Avatar name={k.name} photo={k.s && sphoto(k.s)} />{k.name}
              </button>
            ))}
          </div>
          {pickChild && <p className="cjp-soft">{t("journeyPhone.pickChild")} <button type="button" className="cjp-link" onClick={() => setPickChild(false)}>{t("journeyPhone.cancel")}</button></p>}
        </div>

        {msg && <p className={msg.ok ? "cjp-ok" : "cjp-err"} role="status">{msg.text}</p>}

        {del && (
          <div className="cjp-confirm" role="alertdialog">
            <p>{del.text} {t("journeyPhone.cannotUndo")}</p>
            <div className="cjp-row">
              <button type="button" className="cjp-btn-ghost" onClick={() => setDel(null)} disabled={busy}>{t("journeyPhone.cancel")}</button>
              <button type="button" className="cjp-btn-danger" onClick={confirmDelete} disabled={busy}>{busy ? t("journeyPhone.deleting") : t("journeyPhone.deleteBtn")}</button>
            </div>
          </div>
        )}

        {captionEditable && (
          <button type="button" className="cjp-btn" onClick={saveCaption} disabled={busy || caption.trim() === startCaption.trim()}>{t("journeyPhone.save")}</button>
        )}
        <div className="cjp-row">
          {file && <a className="cjp-btn-ghost" href={file.mediaUrl} target="_blank" rel="noopener noreferrer" download><Download size={16} /> {t("journeyPhone.download")}</a>}
          {!del && !pickChild && (
            <button type="button" className="cjp-btn-del" onClick={() => (isBatch ? setChoosing(true) : ask("entry"))}>{t("journeyPhone.delete")}</button>
          )}
        </div>
      </div>

      {choosing && (
        <Sheet title={t("journeyPhone.delete")} onClose={() => setChoosing(false)}>
          {media.length > 1 && (
            <button className="pu-item pu-item--danger" onClick={() => ask("file")}>{t(file?.kind === "video" ? "journeyPhone.delVideo" : "journeyPhone.delPhoto")}</button>
          )}
          {kids.length > 1 && (
            <button className="pu-item pu-item--danger" onClick={() => { setChoosing(false); setPickChild(true); }}>{t("journeyPhone.delChild")}</button>
          )}
          <button className="pu-item pu-item--danger" onClick={() => ask("all")}>{t("journeyPhone.delAll")}</button>
        </Sheet>
      )}
    </div>,
    document.body
  );
}

// ── Feed rows ────────────────────────────────────────────────────────────────
function BatchCard({ item, byId, inChild, onOpen }) {
  const { t } = useTranslation("staff");
  const photos = item.files.filter(f => f.kind !== "video").length;
  const videos = item.files.length - photos;
  const files = [photos && t("journeyPhone.photos", { count: photos }), videos && t("journeyPhone.videos", { count: videos })].filter(Boolean).join(" · ");
  const who = inChild
    ? (item.studentIds.length > 1 ? t("journeyPhone.withOthers", { count: item.studentIds.length - 1 }) : "")
    : t("journeyPhone.children", { count: item.studentIds.length });
  const shown = item.files.slice(0, 3);
  return (
    <li>
      <button type="button" className="cjp-card" onClick={onOpen}>
        {item.caption && <span className="cjp-title">{item.caption}</span>}
        <span className="cjp-line">
          {!inChild && <Faces ids={item.studentIds} byId={byId} />}
          <span className="cjp-soft">{[files, who].filter(Boolean).join(" · ")}{item.visibility === "staff_only" ? ` · ${t("journeyPhone.staffOnly")}` : ""}</span>
        </span>
        <span className="cjp-strip">
          {shown.map((f, i) => <Thumb key={f.mediaUrl} file={f} more={i === 2 ? item.files.length - 3 : 0} />)}
        </span>
      </button>
    </li>
  );
}

function EntryRow({ item, byId, onOpen }) {
  const { t } = useTranslation(["staff", "parent"]);
  const e = item.entry;
  const s = byId.get(e.studentId);
  const name = e.studentName || (s && sname(s)) || t("journey.student");
  const kind = t(`journey.kinds.${KIND_CLASS[e.kind] ? e.kind : "observation"}`);
  const stars = e.level ? " " + "★".repeat(e.level) : "";
  const text = e.kind === "observation"
    ? `${labelFor("domain", e.domain, DOMAIN_LABELS[e.domain] || "")}${stars}${e.observationText ? ` · ${e.observationText}` : ""}`
    : e.kind === "milestone" || e.kind === "achievement" ? `⭐ ${e.milestoneTitle || e.caption || ""}`
    : e.artworkTitle || e.caption || "";
  const thumb = e.mediaUrl && (e.kind === "video" ? e.thumbnailUrl : e.thumbnailUrl || e.mediaUrl);
  return (
    <li>
      <button type="button" className="cjp-row-btn" onClick={onOpen}>
        <Avatar name={name} photo={s && sphoto(s)} />
        <span className="cjp-info">
          <span className="cjp-name">{name}</span>
          <span className="cjp-soft cjp-clip">{text}</span>
        </span>
        {thumb ? <img className="cjp-thumb" src={thumb} alt="" loading="lazy" /> : <span className={`cjp-kind cjp-kind--${KIND_CLASS[e.kind] || "obs"}`}>{kind}</span>}
      </button>
    </li>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function ChildJourneyPhone() {
  const { t } = useTranslation(["staff", "parent"]);
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const childId = params.get("child") || "";
  const openId = params.get("open") || "";

  const [entries, setEntries] = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("all");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(null);   // null | "more" | "child"
  const searchBox = useSearch(search, setSearch, t("journeyPhone.searchHint"));

  const load = useCallback(async (quiet) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const [{ entries: list }, kids] = await Promise.all([
        getEntries({ academicYear: currentAcademicYear(), limit: 5000 }),
        getStudents().catch(() => null),
      ]);
      setEntries(list || []);
      if (kids) setStudents(kids);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const byId = useMemo(() => new Map(students.map(s => [sid(s), s])), [students]);
  const today = localISO();

  // Latest entry date per child, for the missed strip and the child header.
  const lastDate = useMemo(() => {
    const m = new Map();
    for (const e of entries) if (e.date && (m.get(e.studentId) || "") < e.date) m.set(e.studentId, e.date);
    return m;
  }, [entries]);
  const missed = useMemo(() => students
    .filter(s => { const d = lastDate.get(sid(s)); return !d || daysBetween(d, today) >= RECENT_DAYS; })
    .sort((a, b) => (lastDate.get(sid(a)) || "").localeCompare(lastDate.get(sid(b)) || "") || sname(a).localeCompare(sname(b))),
  [students, lastDate, today]);

  const q = search.trim().toLowerCase();
  const scoped = useMemo(() => {
    let list = entries;
    if (childId) list = list.filter(e => e.studentId === childId);
    else if (q) list = list.filter(e => (e.studentName || sname(byId.get(e.studentId) || {}) || "").toLowerCase().includes(q));
    return list;
  }, [entries, childId, q, byId]);
  const allItems = useMemo(() => buildItems(scoped), [scoped]);
  const counts = useMemo(() => {
    const c = { all: allItems.length, memories: 0, observations: 0, artwork: 0, milestones: 0 };
    for (const it of allItems) c[it.tab] = (c[it.tab] || 0) + 1;
    return c;
  }, [allItems]);
  const items = tab === "all" ? allItems : allItems.filter(it => it.tab === tab);
  const found = !childId && q ? students.filter(s => sname(s).toLowerCase().includes(q)).slice(0, 12) : [];

  // The open card: searched across all entries, so it survives tab changes.
  const everyItem = useMemo(() => buildItems(entries), [entries]);
  const openItem = openId ? everyItem.find(it => it.id === openId) : null;

  const pushed = location.state?.cj;
  function go(next) {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) v ? p.set(k, v) : p.delete(k);
    setParams(p, { state: { cj: (pushed || 0) + 1 } });
  }
  function back(key) {
    if (pushed) navigate(-1);
    else { const p = new URLSearchParams(params); p.delete(key); setParams(p, { replace: true }); }
  }
  const openChild = id => { setSearch(""); setTab("all"); go({ child: id, open: "" }); };

  const child = childId ? byId.get(childId) : null;
  const childName = child ? sname(child) : entries.find(e => e.studentId === childId)?.studentName || "";
  const addUrl = path => `/child-journey/${path}${childId ? `?studentId=${encodeURIComponent(childId)}` : ""}`;

  function dayLabel(iso) {
    if (!iso) return "";
    const d = daysBetween(iso, today);
    const date = formatDate(`${iso}T00:00:00`, { weekday: "short", day: "numeric", month: "short" });
    return d === 0 ? `${t("journeyPhone.today")} · ${date}` : d === 1 ? `${t("journeyPhone.yesterday")} · ${date}` : date;
  }
  function lastText() {
    const d = lastDate.get(childId);
    if (!d) return t("journeyPhone.lastNever");
    const n = daysBetween(d, today);
    return n <= 0 ? t("journeyPhone.lastToday") : t("journeyPhone.lastDays", { count: n });
  }

  return (
    <div className="pu cjp">
      <style>{CSS}</style>
      <MobileBarActions>{!childId && searchBox.button}</MobileBarActions>

      {childId && (
        <div className="cjp-child">
          <button type="button" className="cjp-back" onClick={() => back("child")}><ChevronLeft size={18} /> {t("journeyPhone.everyone")}</button>
          <div className="cjp-line">
            <span className="cjp-bigface"><Avatar name={childName || "?"} photo={child && sphoto(child)} /></span>
            <span>
              <span className="cjp-title">{childName}</span>
              <span className="cjp-soft">{[child && sclass(child), lastText()].filter(Boolean).join(" · ")}</span>
            </span>
          </div>
        </div>
      )}

      {childId ? (
        <button type="button" className="cjp-add" onClick={() => setAdding("child")}>
          <Camera size={22} aria-hidden="true" />
          <span><b>{t("journeyPhone.addFor", { name: childName.split(" ")[0] || childName })}</b><small>{t("journeyPhone.addForHint")}</small></span>
        </button>
      ) : (
        <div className="cjp-add">
          <button type="button" className="cjp-add-main" onClick={() => navigate(addUrl("media"))}>
            <Camera size={22} aria-hidden="true" />
            <span><b>{t("journeyPhone.addMedia")}</b><small>{t("journeyPhone.addMediaHint")}</small></span>
          </button>
          <button type="button" className="cjp-add-more" onClick={() => setAdding("more")}>{t("journeyPhone.more")} <ChevronDown size={14} /></button>
        </div>
      )}

      {!childId && searchBox.field && <div className="cjp-search">{searchBox.field}</div>}

      {!loading && !error && !childId && !q && missed.length > 0 && (
        <section className="cjp-missed">
          <h3>{t("journeyPhone.missed", { count: missed.length })}</h3>
          <div className="cjp-facerow">
            {missed.map(s => (
              <button key={sid(s)} type="button" className="cjp-mf" onClick={() => openChild(sid(s))}>
                <Avatar name={sname(s)} photo={sphoto(s)} /><span>{sname(s).split(" ")[0]}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {found.length > 0 && (
        <section className="cjp-missed cjp-found">
          <h3>{t("journeyPhone.childrenFound")}</h3>
          <div className="cjp-facerow">
            {found.map(s => (
              <button key={sid(s)} type="button" className="cjp-mf" onClick={() => openChild(sid(s))}>
                <Avatar name={sname(s)} photo={sphoto(s)} /><span>{sname(s).split(" ")[0]}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <PhoneTools>
        {TABS.map(k => (
          <Chip key={k} label={t(`parent:journey.cat.${k}`)} count={loading ? null : counts[k] || 0} active={tab === k} onClick={() => setTab(k)} />
        ))}
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={() => load()} /> : items.length === 0 ? (
        <Empty><p>{q && !scoped.length ? t("journeyPhone.noMatch") : allItems.length ? t("journey.noneKind") : t("journey.none")}</p></Empty>
      ) : (
        <ul className="cjp-feed">
          {items.map((it, i) => (
            <FeedItem key={it.id} it={it} prev={items[i - 1]} byId={byId} inChild={!!childId} dayLabel={dayLabel} onOpen={() => go({ open: it.id })} />
          ))}
        </ul>
      )}

      {openItem && (
        <Viewer
          key={`${openItem.id}-${mediaOf(openItem).length}-${openItem.studentIds.length}`}
          item={openItem} byId={byId}
          onClose={() => back("open")}
          onChanged={gone => { load(true); if (gone) back("open"); }}
        />
      )}

      {adding && (
        <Sheet title={adding === "child" ? t("journeyPhone.addFor", { name: childName }) : t("journeyPhone.moreTitle")} onClose={() => setAdding(null)}>
          {adding === "child" && <button className="pu-item" onClick={() => navigate(addUrl("media"))}>📸 {t("journey.media")}</button>}
          <button className="pu-item" onClick={() => navigate(addUrl("observe"))}>📝 {t("journey.observation")}</button>
          <button className="pu-item" onClick={() => navigate(addUrl("artwork"))}>🎨 {t("journey.artwork")}</button>
          <button className="pu-item" onClick={() => navigate(addUrl("milestone"))}>⭐ {t("journey.milestone")}</button>
        </Sheet>
      )}
    </div>
  );
}

function FeedItem({ it, prev, byId, inChild, dayLabel, onOpen }) {
  const heading = it.date !== prev?.date && <li className="cjp-day">{dayLabel(it.date)}</li>;
  return (
    <>
      {heading}
      {it.type === "batch"
        ? <BatchCard item={it} byId={byId} inChild={inChild} onOpen={onOpen} />
        : <EntryRow item={it} byId={byId} onOpen={onOpen} />}
    </>
  );
}

const CSS = `
.cjp { padding-bottom: 24px; }
.cjp .pu-ava { flex-shrink: 0; }
.cjp-add { display: flex; align-items: stretch; margin: 12px 16px 10px; background: var(--yd-yellow); border-radius: 16px; overflow: hidden; color: var(--yd-charcoal); }
button.cjp-add { width: calc(100% - 32px); border: none; gap: 12px; align-items: center; padding: 14px 16px; font: inherit; text-align: left; cursor: pointer; }
.cjp-add-main { flex: 1; display: flex; gap: 12px; align-items: center; padding: 14px 16px; border: none; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; min-width: 0; }
.cjp-add b { display: block; font-size: 15.5px; font-weight: 800; }
.cjp-add small { display: block; font-size: 12px; font-weight: 600; opacity: .72; margin-top: 1px; }
.cjp-add-more { display: flex; align-items: center; gap: 3px; margin: 10px 10px 10px 0; padding: 0 12px; border: none; border-radius: 10px; background: rgba(255,255,255,.55); font: inherit; font-size: 13px; font-weight: 800; color: inherit; cursor: pointer; }
.cjp-add:active, .cjp-add-main:active { filter: brightness(.96); }
.cjp-search { padding: 0 16px 8px; }
.cjp-missed { margin: 0 16px 10px; padding: 10px 12px 8px; border: 1px solid #FDE68A; background: #FFFBEB; border-radius: 14px; }
.cjp-found { border-color: var(--yd-border-light); background: var(--yd-surface); }
.cjp-missed h3 { margin: 0; font-size: 13px; font-weight: 800; color: #92400E; }
.cjp-found h3 { color: var(--yd-text-muted); }
.cjp-facerow { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; padding-top: 8px; }
.cjp-facerow::-webkit-scrollbar { display: none; }
.cjp-mf { display: flex; flex-direction: column; align-items: center; gap: 4px; width: 56px; flex-shrink: 0; padding: 0; border: none; background: none; font: inherit; font-size: 11.5px; font-weight: 700; color: #78350F; cursor: pointer; }
.cjp-found .cjp-mf { color: var(--yd-text); }
.cjp-mf span { max-width: 56px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cjp-feed { list-style: none; margin: 0; padding: 0; }
.cjp-day { padding: 14px 16px 6px; font-size: 12px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: var(--yd-text-muted); }
.cjp-card { display: flex; flex-direction: column; gap: 6px; width: calc(100% - 32px); margin: 0 16px 10px; padding: 12px; border: 1px solid var(--yd-border-light); border-radius: 16px; background: var(--yd-surface); font: inherit; text-align: left; cursor: pointer; }
.cjp-title { display: block; font-size: 15px; font-weight: 800; color: var(--yd-charcoal); }
.cjp-line { display: flex; align-items: center; gap: 10px; min-width: 0; }
.cjp-soft { display: block; font-size: 12.5px; color: var(--yd-text-muted); }
.cjp-clip { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cjp-faces { display: flex; flex-shrink: 0; }
.cjp-faces .pu-ava { width: 24px; height: 24px; font-size: 10px; border: 2px solid var(--yd-surface); margin-left: -7px; }
.cjp-faces .pu-ava:first-child { margin-left: 0; }
.cjp-strip { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 2px; }
.cjp-ph { position: relative; aspect-ratio: 1; border-radius: 10px; overflow: hidden; background: var(--yd-bg-sunken); }
.cjp-ph img, .cjp-ph-blank { width: 100%; height: 100%; object-fit: cover; display: block; background: #1E293B; }
.cjp-v { position: absolute; left: 5px; bottom: 5px; background: rgba(0,0,0,.62); color: #fff; font-size: 11px; font-weight: 700; padding: 1px 6px; border-radius: 6px; }
.cjp-more { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(15,23,42,.55); color: #fff; font-size: 18px; font-weight: 800; }
.cjp-row-btn { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 16px; border: none; border-top: 1px solid var(--yd-border-light); background: none; font: inherit; text-align: left; cursor: pointer; }
.cjp-day + li .cjp-row-btn { border-top: none; }
.cjp-info { flex: 1; min-width: 0; }
.cjp-name { display: block; font-size: 14.5px; font-weight: 700; color: var(--yd-charcoal); }
.cjp-thumb { width: 46px; height: 46px; border-radius: 9px; object-fit: cover; flex-shrink: 0; }
.cjp-kind { flex-shrink: 0; font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 12px; }
.cjp-kind--obs { background: #EEF2FF; color: #3730A3; }
.cjp-kind--art { background: #FDF4FF; color: #6B21A8; }
.cjp-kind--mil { background: #FFFBEB; color: #92400E; }
.cjp-kind--pho { background: #FFF7ED; color: #9A3412; }
.cjp-child { padding: 10px 16px 0; }
.cjp-back { display: inline-flex; align-items: center; gap: 2px; margin: 0 0 8px -6px; padding: 4px 6px; border: none; background: none; font: inherit; font-size: 13.5px; font-weight: 700; color: var(--yd-text-muted); cursor: pointer; }
.cjp-bigface .pu-ava { width: 52px; height: 52px; font-size: 18px; }
/* viewer */
.cjp-viewer { position: fixed; inset: 0; z-index: 1000; display: flex; flex-direction: column; background: #0B0F19; overflow-y: auto; }
.cjp-vhead { display: flex; align-items: center; gap: 8px; padding: 10px 14px; color: #fff; font-size: 13.5px; font-weight: 700; }
.cjp-vhead span { margin-left: auto; }
.cjp-vx { display: flex; padding: 6px; border: none; background: none; color: #fff; cursor: pointer; }
.cjp-track { display: flex; flex-shrink: 0; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; height: min(46vh, 480px); }
.cjp-track::-webkit-scrollbar { display: none; }
.cjp-slide { flex: 0 0 100%; scroll-snap-align: center; display: flex; align-items: center; justify-content: center; }
.cjp-slide img, .cjp-slide video { max-width: 100%; max-height: 100%; object-fit: contain; }
.cjp-dots { display: flex; justify-content: center; gap: 6px; padding: 10px 0; }
.cjp-dots span { width: 7px; height: 7px; border-radius: 50%; background: #475569; }
.cjp-dots span.on { background: #fff; }
.cjp-vsheet { flex: 1; display: flex; flex-direction: column; gap: 12px; margin-top: 8px; padding: 16px; background: var(--yd-surface); border-radius: 20px 20px 0 0; }
.cjp-label { font-size: 11.5px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; color: var(--yd-text-muted); margin-bottom: 6px; }
.cjp-text { margin: 0; font-size: 14.5px; line-height: 1.5; color: var(--yd-text); }
.cjp-mil { font-size: 16px; font-weight: 800; color: #78350F; }
.cjp-input { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid var(--yd-border); border-radius: 12px; font: inherit; font-size: 15px; resize: vertical; }
.cjp-kids { display: flex; flex-wrap: wrap; gap: 6px; }
.cjp-kid { display: inline-flex; align-items: center; gap: 6px; padding: 3px 11px 3px 3px; border: 1px solid var(--yd-border-light); border-radius: 20px; background: var(--yd-surface); font: inherit; font-size: 13px; font-weight: 600; color: var(--yd-text); }
.cjp-kid .pu-ava { width: 24px; height: 24px; font-size: 10px; }
.cjp-kid:disabled { opacity: 1; }
.cjp-kid.pick { border-color: #FCA5A5; background: #FEF2F2; cursor: pointer; }
.cjp-row { display: flex; gap: 10px; align-items: center; }
.cjp-btn { padding: 13px; border: none; border-radius: 12px; background: var(--yd-yellow); font: inherit; font-size: 15px; font-weight: 800; color: var(--yd-charcoal); cursor: pointer; }
.cjp-btn:disabled { opacity: .45; cursor: default; }
.cjp-btn-ghost { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 12px; border: 1px solid var(--yd-border); border-radius: 12px; background: var(--yd-surface); font: inherit; font-size: 14px; font-weight: 700; color: var(--yd-text); text-decoration: none; cursor: pointer; }
.cjp-btn-del { flex: 1; padding: 12px; border: 1px solid #FECACA; border-radius: 12px; background: var(--yd-surface); font: inherit; font-size: 14px; font-weight: 800; color: #B91C1C; cursor: pointer; }
.cjp-btn-danger { flex: 1; padding: 12px; border: none; border-radius: 12px; background: #DC2626; font: inherit; font-size: 14px; font-weight: 800; color: #fff; cursor: pointer; }
.cjp-confirm { padding: 12px; border: 1px solid #FECACA; background: #FEF2F2; border-radius: 12px; }
.cjp-confirm p { margin: 0 0 10px; font-size: 14px; color: #7F1D1D; }
.cjp-link { border: none; background: none; padding: 0; font: inherit; font-weight: 700; color: var(--yd-info); cursor: pointer; }
.cjp-ok, .cjp-err { margin: 0; font-size: 13.5px; font-weight: 600; }
.cjp-ok { color: #047857; }
.cjp-err { color: #B91C1C; }
`;
