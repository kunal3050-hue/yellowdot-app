/**
 * HomeActivities.jsx — Parent Module · Home activities
 * ────────────────────────────────────────────────────────────────────────────
 * What the class's teacher sent to try at home this week: what is needed, the
 * steps and any worksheet to open. The family marks one done, with an optional
 * photo and note, and sees the teacher's heart or reply.
 *
 * /parent-home-activities?week=<Monday>&child=<studentId> (the notification's
 * link) opens that week for that child.
 *
 * Reads /api/parent/home-activities (ownership-scoped). Theme tokens only.
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import useParentProfile from "../hooks/useParentProfile";
import { getHomeActivities, getHomeActivityPhoto, markHomeActivity, openHomeActivityFile, undoHomeActivity } from "../services/parentService";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { AREA, addDays } from "../../../pages/lessonPlans/lessonMeta";
import { formatDate } from "../../../i18n/format";
import { labelFor } from "../../../i18n/values";
import { shrinkPhoto } from "../../../utils/shrinkPhoto";

const errorText = (e, fallback) => e?.response?.data?.error || fallback;
const utc = iso => new Date(`${iso}T00:00:00Z`);
const day = iso => formatDate(utc(iso), { day: "numeric", month: "short", timeZone: "UTC" });

function Card({ children, style }) {
  return (
    <div style={{
      background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
      border: `1px solid ${colors.surface.border}`, padding: spacing.lg, ...style,
    }}>{children}</div>
  );
}

function Pill({ primary, selected, disabled, onClick, label, children }) {
  const on = primary || selected;
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={selected} aria-label={label} style={{
      minHeight: 44, minWidth: 44, padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 14, fontWeight: on ? 700 : 600,
      border: `1.5px solid ${on ? colors.yellow500 : colors.surface.border}`,
      background: on ? colors.yellow100 : colors.surface.card, color: on ? colors.text.onYellow : colors.text.secondary,
      opacity: disabled ? 0.6 : 1,
    }}>{children}</button>
  );
}

export default function HomeActivities() {
  const { t } = useTranslation("parent");
  const { children, loading: profileLoading } = useParentProfile();
  const [params] = useSearchParams();
  const [picked, setPicked] = useState(() => params.get("child") || "");
  const [week, setWeek] = useState(() => params.get("week") || "");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [marking, setMarking] = useState(null);

  const child = children.find(c => c.studentId === picked) || children[0];
  const childId = child?.studentId || "";
  const first = child?.studentName ? child.studentName.split(" ")[0] : t("medication.yourChild");

  const load = useCallback(async () => {
    if (!childId) return;
    setError("");
    try { setData(await getHomeActivities(childId, week)); }
    catch (e) { setError(errorText(e, t("homeAct.loadFailed"))); }
  }, [childId, week, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const undo = async a => {
    if (!window.confirm(t("homeAct.undoConfirm"))) return;
    try { await undoHomeActivity(childId, a.id); await load(); }
    catch (e) { setError(errorText(e, t("homeAct.saveFailed"))); }
  };
  const openFile = async (a, f) => {
    try { await openHomeActivityFile(childId, a.id, f); }
    catch { setError(t("homeAct.fileFailed")); }
  };

  const list = data?.activities || [];
  const done = list.filter(a => a.response).length;
  const isThisWeek = !!data && data.today >= data.week && data.today < data.nextWeek;

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("homeAct.title")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>{t("homeAct.subtitle", { name: first })} 🏡</p>
      </header>

      {children.length > 1 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
          {children.map(c => (
            <Pill key={c.studentId} selected={c.studentId === childId} onClick={() => { setData(null); setPicked(c.studentId); }}>
              {(c.studentName || c.studentId).split(" ")[0]}
            </Pill>
          ))}
        </div>
      )}

      {data && (
        <div style={{ display: "flex", alignItems: "center", gap: spacing.sm }}>
          <Pill label={t("lessons.prevWeek")} onClick={() => setWeek(data.prevWeek)}>‹</Pill>
          <div style={{ flex: 1, textAlign: "center" }}>
            <div style={{ fontWeight: 700, color: colors.text.primary }}>{isThisWeek ? t("lessons.thisWeek") : `${day(data.week)} – ${day(addDays(data.week, 6))}`}</div>
            {list.length > 0 && <div style={{ ...typography.caption, color: colors.text.muted }}>{t("homeAct.progress", { done, total: list.length })}</div>}
          </div>
          <Pill label={t("lessons.nextWeek")} onClick={() => setWeek(data.nextWeek)}>›</Pill>
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error} <button type="button" onClick={load} style={{ background: "none", border: "none", color: colors.text.secondary, fontWeight: 600, cursor: "pointer" }}>{t("common:actions.retry")}</button>
        </div>
      )}

      {!profileLoading && !children.length ? (
        <Card style={{ textAlign: "center" }}><p style={{ ...typography.body, color: colors.text.muted, margin: 0 }}>{t("health.noChildren")}</p></Card>
      ) : !data ? (!error && <div style={{ height: 160, borderRadius: radius.card, background: colors.gray100 }} />) : !list.length ? (
        <Card style={{ textAlign: "center" }}>
          <div style={{ fontSize: 32 }} aria-hidden="true">🏡</div>
          <p style={{ ...typography.body, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>{t("homeAct.empty")}</p>
        </Card>
      ) : list.map(a => (
        <Activity key={a.id} a={a} childId={childId} onDone={() => setMarking(a)} onUndo={() => undo(a)} onFile={f => openFile(a, f)} />
      ))}

      {marking && <MarkDone a={marking} childId={childId} name={first} onClose={() => setMarking(null)} onSaved={() => { setMarking(null); load(); }} />}
    </div>
  );
}

function Activity({ a, childId, onDone, onUndo, onFile }) {
  const { t } = useTranslation("parent");
  const area = AREA[a.learningArea];
  const r = a.response;
  return (
    <Card style={{ borderLeft: `4px solid ${area?.color || colors.yellow500}` }}>
      <div style={{ display: "flex", gap: spacing.sm, alignItems: "flex-start" }}>
        <span style={{ fontSize: 24 }} aria-hidden="true">{area?.emoji || "🏡"}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={{ ...typography.title, color: colors.text.primary, margin: 0 }}>{a.title}</h2>
          <div style={{ fontSize: 13, color: colors.text.muted, marginTop: 2 }}>
            {[area && labelFor("area", a.learningArea, area.label), a.durationMins ? t("homeAct.mins", { count: a.durationMins }) : ""].filter(Boolean).join(" · ")}
          </div>
        </div>
        {r && <span style={{ fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: radius.pill, background: colors.successSoft, color: colors.successStrong, whiteSpace: "nowrap" }}>{t("homeAct.done")}</span>}
      </div>

      {a.materials && <p style={{ fontSize: 14, color: colors.text.secondary, margin: `${spacing.md}px 0 0` }}><strong>{t("homeAct.need")}</strong> {a.materials}</p>}
      <p style={{ fontSize: 15, lineHeight: 1.55, color: colors.text.primary, margin: `${spacing.sm}px 0 0`, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{a.steps}</p>

      {a.files.length > 0 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap", marginTop: spacing.md }}>
          {a.files.map(f => <Pill key={f.id} onClick={() => onFile(f)}>📄 {f.fileName}</Pill>)}
        </div>
      )}

      {r && (r.hasPhoto || r.note) && (
        <div style={{ marginTop: spacing.md, paddingTop: spacing.md, borderTop: `1px solid ${colors.surface.border}`, display: "grid", gap: spacing.sm }}>
          {r.hasPhoto && <OwnPhoto key={r.doneAt} childId={childId} activityId={a.id} alt={t("homeAct.yourPhoto")} />}
          {r.note && <p style={{ margin: 0, fontSize: 14, color: colors.text.secondary, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{r.note}</p>}
        </div>
      )}
      {r && (r.heart || r.reply) && (
        <p style={{ margin: `${spacing.md}px 0 0`, padding: spacing.md, borderRadius: radius.lg, background: colors.yellow100, color: colors.text.onYellow, fontSize: 14, overflowWrap: "anywhere" }}>
          {r.heart && "❤️ "}{r.reply ? <><strong>{r.repliedByName}:</strong> {r.reply}</> : t("homeAct.lovedBy", { name: r.repliedByName })}
        </p>
      )}

      <div style={{ display: "flex", gap: spacing.xs, marginTop: spacing.md, flexWrap: "wrap" }}>
        <Pill primary={!r} onClick={onDone}>{t(r ? "homeAct.change" : "homeAct.weDidIt")}</Pill>
        {r && <Pill onClick={onUndo}>{t("homeAct.undo")}</Pill>}
      </div>
    </Card>
  );
}

function OwnPhoto({ childId, activityId, alt }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let on = true;
    getHomeActivityPhoto(childId, activityId).then(p => { if (on) setSrc(p); }).catch(() => {});
    return () => { on = false; };
  }, [childId, activityId]);
  return src ? <img src={src} alt={alt} style={{ width: "100%", maxHeight: 280, objectFit: "contain", borderRadius: radius.lg, background: colors.gray100 }} /> : null;
}

function MarkDone({ a, childId, name, onClose, onSaved }) {
  const { t } = useTranslation("parent");
  const [note, setNote] = useState(a.response?.note || "");
  const [photo, setPhoto] = useState("");                               // newly picked
  const [kept, setKept] = useState(!!a.response?.hasPhoto);             // the one already sent
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pick = async e => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try { setPhoto(await shrinkPhoto(file)); setError(""); }
    catch { setError(t("homeAct.photoFailed")); }
  };
  const save = async () => {
    setBusy(true); setError("");
    // Left out: keep what is there. "": take the old photo away.
    const change = photo || (a.response?.hasPhoto && !kept ? "" : undefined);
    try { await markHomeActivity(childId, a.id, { note, photo: change }); onSaved(); }
    catch (e) { setError(errorText(e, t("homeAct.saveFailed"))); setBusy(false); }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={a.title} onClick={busy ? undefined : onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 1000 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: colors.surface.card, width: "100%", maxWidth: 520, boxSizing: "border-box", borderRadius: `${radius.card}px ${radius.card}px 0 0`, padding: spacing.lg, display: "grid", gap: spacing.md, maxHeight: "90vh", overflowY: "auto" }}>
        <h2 style={{ ...typography.h2, margin: 0, color: colors.text.primary }}>{t("homeAct.howWasIt")}</h2>
        <p style={{ margin: 0, fontSize: 14, color: colors.text.muted }}>{t("homeAct.optional", { name })}</p>
        {photo ? (
          <div style={{ display: "flex", gap: spacing.md, alignItems: "center" }}>
            <img src={photo} alt={t("homeAct.yourPhoto")} style={{ width: 88, height: 88, objectFit: "cover", borderRadius: radius.lg }} />
            <Pill onClick={() => setPhoto("")}>{t("homeAct.removePhoto")}</Pill>
          </div>
        ) : kept ? (
          <div style={{ display: "flex", gap: spacing.md, alignItems: "center" }}>
            <span style={{ fontSize: 14, color: colors.text.secondary }}>{t("homeAct.photoSent")}</span>
            <Pill onClick={() => setKept(false)}>{t("homeAct.removePhoto")}</Pill>
          </div>
        ) : (
          <label style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 56, borderRadius: radius.lg, border: `1.5px dashed ${colors.surface.border}`, cursor: "pointer", fontWeight: 600, color: colors.text.secondary }}>
            📷 {t("homeAct.addPhoto")}
            <input type="file" accept="image/*" onChange={pick} style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} />
          </label>
        )}
        <label style={{ display: "grid", gap: 4, fontSize: 14, color: colors.text.secondary }}>
          {t("homeAct.note")}
          <textarea rows={3} value={note} maxLength={500} placeholder={t("homeAct.notePlaceholder")} onChange={e => setNote(e.target.value)}
            style={{ width: "100%", boxSizing: "border-box", padding: spacing.md, borderRadius: radius.lg, border: `1px solid ${colors.surface.border}`, background: colors.surface.card, color: colors.text.primary, font: "inherit", fontSize: 16, resize: "vertical" }} />
        </label>
        {error && <p role="alert" style={{ margin: 0, color: colors.dangerStrong, fontSize: 14 }}>{error}</p>}
        <div style={{ display: "flex", gap: spacing.sm, justifyContent: "flex-end" }}>
          <Pill onClick={onClose} disabled={busy}>{t("common:actions.cancel")}</Pill>
          <Pill primary onClick={save} disabled={busy}>{busy ? "…" : t("homeAct.saveDone")}</Pill>
        </div>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>{t("homeAct.whoSees")}</p>
      </div>
    </div>
  );
}
