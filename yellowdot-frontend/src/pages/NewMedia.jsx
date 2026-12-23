// ─────────────────────────────────────────────────────────────────────────────
// NewMedia — photos and videos for one or more children's journeys
//
// A teacher picks up to 10 photos/videos (on a phone the picker offers the
// camera), ticks every child in them, and saves once. Each child gets one entry
// per file and their parents one notification. Videos are one minute at most;
// photos are shrunk to 1920 px before upload so parents' data plans survive.
// ─────────────────────────────────────────────────────────────────────────────

import { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { createMediaBatch } from "../services/journeyService";
import {
  uploadJourneyBlob, shrinkPhoto, inspectVideo,
  JOURNEY_MAX_FILES, JOURNEY_MAX_BYTES, JOURNEY_VIDEO_SECONDS,
} from "../services/storageService";
import { getStudents } from "../services/studentService";

const C = {
  charcoal: "var(--yd-charcoal)", soft: "var(--yd-text-soft)", muted: "var(--yd-text-muted)",
  yellow: "var(--yd-yellow)", yellowDark: "var(--yd-yellow-dark)", pale: "var(--yd-yellow-light)",
  line: "rgba(139,125,101,.18)",
};

function todayISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const sid    = s => s.studentId || s.Student_ID || "";
const sname  = s => s.studentName || s.Student_Name || sid(s);
const sclass = s => s.class || s.Class || "";
const sphoto = s => s.Profile_Image || s.photoUrl || "";
const fmtSec = n => `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, "0")}`;

let nextKey = 1;
function revokeUrls(f) {
  if (f.preview) URL.revokeObjectURL(f.preview);
  if (f.posterUrl) URL.revokeObjectURL(f.posterUrl);
}

export default function NewMedia() {
  const { t } = useTranslation("staff");
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [students, setStudents] = useState([]);
  const [picked, setPicked]     = useState(() => new Set(params.get("studentId") ? [params.get("studentId")] : []));
  const [search, setSearch]     = useState("");
  const [files, setFiles]       = useState([]);   // { key, file, kind, preview, duration, poster, problem }
  const [caption, setCaption]   = useState("");
  const [date, setDate]         = useState(todayISO());
  const [visibility, setVisibility] = useState("all_parents");
  const [progress, setProgress] = useState(null); // null | 0..1
  const [error, setError]       = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    getStudents()
      .then(list => setStudents(list.filter(s => (s.status || "Active") === "Active")))
      .catch(() => setError(t("journeyMedia.studentsFailed")));
  }, [t]);

  // Object URLs for previews are released when a file leaves or the page closes.
  const filesRef = useRef(files);
  useEffect(() => { filesRef.current = files; }, [files]);
  useEffect(() => () => filesRef.current.forEach(revokeUrls), []);

  const classes = useMemo(() => {
    const m = new Map();
    for (const s of students) {
      const c = sclass(s);
      if (c) m.set(c, [...(m.get(c) || []), sid(s)]);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [students]);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? students.filter(s => sname(s).toLowerCase().includes(q) || sclass(s).toLowerCase().includes(q)) : students;
    return [...list].sort((a, b) => sname(a).localeCompare(sname(b)));
  }, [students, search]);

  function toggle(id) {
    setPicked(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function toggleClass(ids) {
    setPicked(p => {
      const n = new Set(p);
      const all = ids.every(id => n.has(id));
      ids.forEach(id => (all ? n.delete(id) : n.add(id)));
      return n;
    });
  }

  async function addFiles(list) {
    setError(null);
    const incoming = Array.from(list || []);
    const room = JOURNEY_MAX_FILES - files.length;
    if (incoming.length > room) setError(t("journeyMedia.tooMany", { max: JOURNEY_MAX_FILES }));
    const accepted = [];
    for (const file of incoming.slice(0, Math.max(0, room))) {
      const kind = file.type.startsWith("video/") ? "video" : file.type.startsWith("image/") ? "photo" : null;
      if (!kind) { setError(t("journeyMedia.wrongType")); continue; }
      const item = { key: nextKey++, file, kind, preview: URL.createObjectURL(file), duration: 0, poster: null, problem: "" };
      if (kind === "video") {
        const info = await inspectVideo(file);
        item.duration = info.duration;
        item.poster = info.poster;
        item.posterUrl = info.poster ? URL.createObjectURL(info.poster) : "";
        if (info.duration > JOURNEY_VIDEO_SECONDS + 1) item.problem = t("journeyMedia.videoTooLong", { max: JOURNEY_VIDEO_SECONDS });
      }
      if (file.size > JOURNEY_MAX_BYTES && kind === "video") item.problem = item.problem || t("journeyMedia.videoTooBig");
      accepted.push(item);
    }
    // Two quick picks can both pass the room check above; never keep more than the cap.
    setFiles(f => {
      const all = [...f, ...accepted];
      all.slice(JOURNEY_MAX_FILES).forEach(revokeUrls);
      return all.slice(0, JOURNEY_MAX_FILES);
    });
    if (fileRef.current) fileRef.current.value = "";
  }

  function removeFile(key) {
    setFiles(f => {
      const gone = f.find(x => x.key === key);
      if (gone) revokeUrls(gone);
      return f.filter(x => x.key !== key);
    });
  }

  const blocked = files.some(f => f.problem);
  const saving  = progress !== null;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!files.length)  return setError(t("journeyMedia.needFile"));
    if (blocked)        return setError(t("journeyMedia.fixProblems"));
    if (!picked.size)   return setError(t("journeyMedia.needChild"));

    setError(null);
    setProgress(0);
    try {
      // Shrink photos first so progress reflects what is actually sent.
      const blobs = await Promise.all(files.map(f => (f.kind === "photo" ? shrinkPhoto(f.file) : f.file)));
      const total = blobs.reduce((n, b, i) => n + b.size + (files[i].poster?.size || 0), 0) || 1;
      let done = 0;
      const items = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const blob = blobs[i];
        const ext = blob === f.file ? (f.file.name.split(".").pop() || (f.kind === "video" ? "mp4" : "jpg")).toLowerCase() : "jpg";
        const mediaUrl = await uploadJourneyBlob(blob, ext, p => setProgress((done + p * blob.size) / total));
        done += blob.size;
        let thumbnailUrl = "";
        if (f.poster) {
          thumbnailUrl = await uploadJourneyBlob(f.poster, "jpg", p => setProgress((done + p * f.poster.size) / total));
          done += f.poster.size;
        }
        items.push({ kind: f.kind, mediaUrl, thumbnailUrl, ...(f.kind === "video" && { durationSec: Math.round(f.duration) }) });
      }
      setProgress(1);

      const chosen = students.filter(s => picked.has(sid(s)));
      await createMediaBatch({
        students: chosen.map(s => ({ studentId: sid(s), studentName: sname(s), classId: s.classId || "" })),
        items,
        caption: caption.trim(),
        date,
        visibility,
      });
      navigate("/child-journey");
    } catch (err) {
      setError(err.response?.data?.error || (err.code?.startsWith?.("storage/") ? t("journeyMedia.uploadFailed") : err.message));
      setProgress(null);
    }
  }

  const INPUT = {
    fontSize: 14, padding: "10px 14px", borderRadius: 10, border: `1.5px solid ${C.line}`,
    background: "#fff", color: C.charcoal, fontWeight: 500, fontFamily: "inherit", width: "100%",
  };
  const LABEL = { fontSize: 13, fontWeight: 700, color: C.soft, marginBottom: 6, display: "block" };

  return (
    <div>
      <style>{`
        .nm-page, .nm-page * { box-sizing: border-box; }
        .nm-btn { background: linear-gradient(135deg,var(--yd-yellow),var(--yd-yellow-dark)); color: var(--yd-black); border: none; font-weight: 800; cursor: pointer; }
        .nm-btn:disabled { opacity: .55; cursor: not-allowed; }
        .nm-drop { border: 2px dashed rgba(139,125,101,.28); border-radius: 14px; background: rgba(255,253,247,.8); cursor: pointer; }
        .nm-drop:hover { border-color: var(--yd-yellow); background: var(--yd-yellow-light); }
        .nm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 10px; }
        .nm-tile { position: relative; aspect-ratio: 1; border-radius: 12px; overflow: hidden; background: #F3F1EC; border: 1px solid ${C.line}; }
        .nm-tile img, .nm-tile video { width: 100%; height: 100%; object-fit: cover; display: block; }
        .nm-x { position: absolute; top: 6px; right: 6px; width: 28px; height: 28px; border-radius: 50%; border: none; background: rgba(0,0,0,.6); color: #fff; font-weight: 700; cursor: pointer; }
        .nm-badge { position: absolute; left: 6px; bottom: 6px; padding: 2px 7px; border-radius: 8px; background: rgba(0,0,0,.6); color: #fff; font-size: 11px; font-weight: 700; }
        .nm-problem { position: absolute; inset: auto 0 0 0; padding: 4px 6px; background: rgba(153,27,27,.88); color: #fff; font-size: 11px; font-weight: 700; line-height: 1.25; }
        .nm-chip { padding: 6px 12px; border-radius: 999px; border: 1.5px solid ${C.line}; background: #fff; font-size: 12px; font-weight: 700; color: ${C.soft}; cursor: pointer; font-family: inherit; }
        .nm-chip.on { background: var(--yd-yellow-light); border-color: var(--yd-yellow); color: ${C.charcoal}; }
        .nm-kids { max-height: 320px; overflow-y: auto; border: 1.5px solid ${C.line}; border-radius: 12px; background: #fff; }
        .nm-kid { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-bottom: 1px solid rgba(139,125,101,.08); cursor: pointer; min-height: 48px; }
        .nm-kid:last-child { border-bottom: none; }
        .nm-kid.on { background: var(--yd-yellow-light); }
        .nm-face { width: 32px; height: 32px; border-radius: 50%; background: var(--yd-yellow-light); display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 13px; color: ${C.charcoal}; overflow: hidden; flex-shrink: 0; }
        .nm-face img { width: 100%; height: 100%; object-fit: cover; }
        .nm-bar { height: 8px; border-radius: 4px; background: rgba(139,125,101,.14); overflow: hidden; }
        .nm-bar > div { height: 100%; background: var(--yd-yellow-dark); transition: width 150ms; }
        textarea:focus, select:focus, input:focus { outline: 2px solid var(--yd-yellow) !important; }
        @media (max-width: 640px) { .nm-page { padding: 16px 14px 96px !important; } }
      `}</style>

      <div className="nm-page" style={{ padding: "32px 28px", maxWidth: 720, margin: "0 auto" }}>
        <div className="yd-page-heading nm-head" style={{ marginBottom: 24 }}>
          <button type="button" onClick={() => navigate("/child-journey")}
            style={{ background: "none", border: "none", cursor: "pointer", color: C.muted, fontSize: 13, fontWeight: 600, padding: 0, marginBottom: 12 }}>
            ← {t("journeyMedia.back")}
          </button>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 900, color: C.charcoal, letterSpacing: -0.5 }}>
            📸 {t("journeyMedia.title")}
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted }}>{t("journeyMedia.subtitle")}</p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          {/* Files */}
          <div>
            <label style={LABEL}>{t("journeyMedia.files", { count: files.length, max: JOURNEY_MAX_FILES })}</label>
            {files.length > 0 && (
              <div className="nm-grid" style={{ marginBottom: 10 }}>
                {files.map(f => (
                  <div key={f.key} className="nm-tile">
                    {f.kind === "video"
                      ? (f.posterUrl ? <img src={f.posterUrl} alt="" /> : <video src={f.preview} muted playsInline preload="metadata" />)
                      : <img src={f.preview} alt="" />}
                    {f.kind === "video" && <span className="nm-badge">▶ {fmtSec(f.duration)}</span>}
                    {f.problem && <div className="nm-problem">{f.problem}</div>}
                    {!saving && <button type="button" className="nm-x" aria-label={t("journeyMedia.remove")} onClick={() => removeFile(f.key)}>✕</button>}
                  </div>
                ))}
              </div>
            )}
            {files.length < JOURNEY_MAX_FILES && !saving && (
              <div className="nm-drop" onClick={() => fileRef.current?.click()}
                onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
                onDragOver={e => e.preventDefault()}
                style={{ padding: files.length ? "18px" : "36px 24px", textAlign: "center" }}>
                <div style={{ fontSize: files.length ? 22 : 34, marginBottom: 6 }}>📷 🎬</div>
                <div style={{ fontWeight: 700, fontSize: 14, color: C.charcoal }}>
                  {files.length ? t("journeyMedia.addMore") : t("journeyMedia.pick")}
                </div>
                <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>
                  {t("journeyMedia.limits", { max: JOURNEY_MAX_FILES, seconds: JOURNEY_VIDEO_SECONDS })}
                </div>
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*,video/*" multiple style={{ display: "none" }}
              onChange={e => addFiles(e.target.files)} />
          </div>

          {/* Children */}
          <div>
            <label style={LABEL}>{t("journeyMedia.children", { count: picked.size })}</label>
            {classes.length > 1 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                {classes.map(([name, ids]) => (
                  <button key={name} type="button" className={`nm-chip${ids.every(id => picked.has(id)) ? " on" : ""}`}
                    onClick={() => toggleClass(ids)}>
                    {t("journeyMedia.wholeClass", { name, count: ids.length })}
                  </button>
                ))}
              </div>
            )}
            <input type="search" value={search} onChange={e => setSearch(e.target.value)}
              placeholder={t("journeyMedia.searchPh")} style={{ ...INPUT, marginBottom: 8 }} />
            <div className="nm-kids" role="group" aria-label={t("journeyMedia.childrenAria")}>
              {shown.map(s => {
                const id = sid(s);
                const on = picked.has(id);
                return (
                  <label key={id} className={`nm-kid${on ? " on" : ""}`}>
                    <input type="checkbox" checked={on} onChange={() => toggle(id)} style={{ width: 18, height: 18, accentColor: "var(--yd-yellow-dark)" }} />
                    <span className="nm-face">{sphoto(s) ? <img src={sphoto(s)} alt="" /> : sname(s)[0]?.toUpperCase()}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: C.charcoal }}>{sname(s)}</span>
                      {sclass(s) && <span style={{ fontSize: 12, color: C.muted }}>{sclass(s)}</span>}
                    </span>
                  </label>
                );
              })}
              {!shown.length && <div style={{ padding: 16, fontSize: 13, color: C.muted }}>{t("journeyMedia.noChildren")}</div>}
            </div>
          </div>

          {/* Caption */}
          <div>
            <label style={LABEL}>{t("journeyMedia.caption")}</label>
            <textarea value={caption} onChange={e => setCaption(e.target.value)} rows={2} maxLength={500}
              placeholder={t("journeyMedia.captionPh")} style={{ ...INPUT, resize: "vertical", lineHeight: 1.6 }} />
          </div>

          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <div>
              <label style={LABEL}>{t("journeyMedia.date")}</label>
              <input type="date" value={date} max={todayISO()} onChange={e => setDate(e.target.value)} style={{ ...INPUT, width: 180 }} required />
            </div>
            <div>
              <label style={LABEL}>{t("journeyMedia.visibility")}</label>
              <div style={{ display: "flex", gap: 8 }}>
                {[["all_parents", t("journeyMedia.toParents")], ["staff_only", t("journeyMedia.staffOnly")]].map(([v, label]) => (
                  <button key={v} type="button" className={`nm-chip${visibility === v ? " on" : ""}`}
                    style={{ padding: "9px 14px", fontSize: 13 }} onClick={() => setVisibility(v)}>{label}</button>
                ))}
              </div>
            </div>
          </div>

          {error && (
            <div role="alert" style={{ background: "#fee2e2", border: "1px solid #fecaca", borderRadius: 10, padding: "10px 14px", color: "#991b1b", fontSize: 13, fontWeight: 600 }}>
              {error}
            </div>
          )}

          {saving && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: C.soft, marginBottom: 6 }}>
                {progress < 1 ? t("journeyMedia.uploading", { pct: Math.round(progress * 100) }) : t("journeyMedia.saving")}
              </div>
              <div className="nm-bar"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
            </div>
          )}

          <div style={{ display: "flex", gap: 12 }}>
            <button type="button" onClick={() => navigate("/child-journey")} disabled={saving}
              style={{ flex: 1, padding: "12px 0", borderRadius: 12, border: `1.5px solid ${C.line}`, background: "#fff", color: C.soft, fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "inherit" }}>
              {t("journeyMedia.cancel")}
            </button>
            <button type="submit" className="nm-btn" disabled={saving || blocked}
              style={{ flex: 2, padding: "12px 0", borderRadius: 12, fontSize: 14, fontFamily: "inherit" }}>
              {picked.size > 1
                ? t("journeyMedia.shareMany", { count: picked.size })
                : t("journeyMedia.share")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
