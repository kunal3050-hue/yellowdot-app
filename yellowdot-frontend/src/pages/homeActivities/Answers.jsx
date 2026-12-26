/**
 * Answers.jsx — which families did an activity: their note and photo, and the
 * teacher's heart or short reply. Shared by the desktop drawer and the phone
 * sheet, so its words are translated.
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Heart } from "lucide-react";
import homeActivityService, { homeActivityError } from "../../services/homeActivityService";
import { formatDate } from "../../i18n/format";

const quiet = { fontSize: 13, color: "var(--yd-text-muted)" };

export default function Answers({ activityId, canReply }) {
  const { t } = useTranslation("staff");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try { setData(await homeActivityService.answers(activityId)); }
    catch (e) { setError(homeActivityError(e, t("homeAct.loadFailed"))); }
  }, [activityId, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  if (error) return <p role="alert">{error} <button type="button" className="btn btn-ghost btn-sm" onClick={load}>{t("common:actions.retry")}</button></p>;
  if (!data) return <p style={quiet}>{t("common:actions.loading")}</p>;
  const done = data.children.filter(c => c.response);
  const waiting = data.children.filter(c => !c.response);
  const changed = (studentId, response) =>
    setData(d => ({ ...d, children: d.children.map(c => (c.studentId === studentId ? { ...c, response } : c)) }));

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <p style={{ margin: 0, fontWeight: 600 }}>{t("homeAct.doneOf", { done: done.length, total: data.children.length })}</p>
      {done.map(c => <Answer key={c.studentId} activityId={activityId} child={c} canReply={canReply} onChanged={r => changed(c.studentId, r)} />)}
      {waiting.length > 0 && (
        <div>
          <p style={{ ...quiet, margin: "4px 0", fontWeight: 600 }}>{t("homeAct.notYet")}</p>
          <p style={{ margin: 0, fontSize: 14 }}>{waiting.map(c => c.studentName).join(", ")}</p>
        </div>
      )}
    </div>
  );
}

function Answer({ activityId, child, canReply, onChanged }) {
  const { t } = useTranslation("staff");
  const r = child.response;
  const [photo, setPhoto] = useState("");
  const [writing, setWriting] = useState(false);
  const [reply, setReply] = useState(r.reply);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!r.hasPhoto) return undefined;
    let on = true;
    homeActivityService.photo(activityId, child.studentId).then(p => { if (on) setPhoto(p); }).catch(() => {});
    return () => { on = false; };
  }, [activityId, child.studentId, r.hasPhoto]);

  const react = async change => {
    setBusy(true); setError("");
    try { onChanged(await homeActivityService.react(activityId, child.studentId, change)); setWriting(false); }
    catch (e) { setError(homeActivityError(e, t("homeAct.saveFailed"))); }
    finally { setBusy(false); }
  };

  return (
    <article style={{ border: "1px solid var(--yd-border)", borderRadius: 12, padding: 12, display: "grid", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>{child.studentName}</b>
          <div style={quiet}>{[r.doneByName, formatDate(new Date(r.doneAt), { day: "numeric", month: "short" })].filter(Boolean).join(" · ")}</div>
        </div>
        <button type="button" disabled={!canReply || busy} aria-pressed={r.heart} onClick={() => react({ heart: !r.heart })}
          aria-label={t(r.heart ? "homeAct.takeHeart" : "homeAct.giveHeart", { name: child.studentName })}
          style={{ width: 44, height: 44, borderRadius: 22, border: "1px solid var(--yd-border)", background: r.heart ? "var(--yd-danger-soft)" : "var(--yd-surface)", color: r.heart ? "var(--yd-danger)" : "var(--yd-text-muted)", display: "grid", placeItems: "center", cursor: canReply ? "pointer" : "default" }}>
          <Heart size={20} fill={r.heart ? "currentColor" : "none"} />
        </button>
      </div>
      {photo && <img src={photo} alt={t("homeAct.photoOf", { name: child.studentName })} style={{ width: "100%", maxHeight: 320, objectFit: "contain", borderRadius: 10, background: "var(--yd-soft)" }} />}
      {r.note && <p style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{r.note}</p>}
      {writing ? (
        <form onSubmit={e => { e.preventDefault(); react({ reply }); }} style={{ display: "flex", gap: 8 }}>
          <input autoFocus value={reply} maxLength={300} onChange={e => setReply(e.target.value)} aria-label={t("homeAct.replyTo", { name: child.studentName })}
            style={{ flex: 1, minWidth: 0, height: 44, padding: "0 12px", borderRadius: 10, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", color: "var(--yd-charcoal)", font: "inherit", fontSize: 16 }} />
          <button type="submit" className="btn btn-primary" disabled={busy}>{t("common:actions.save")}</button>
        </form>
      ) : (
        <>
          {r.reply && <p style={{ margin: 0, padding: "8px 12px", borderRadius: 10, background: "var(--yd-soft)", fontSize: 14, overflowWrap: "anywhere" }}><b>{r.repliedByName}:</b> {r.reply}</p>}
          {canReply && <div><button type="button" className="btn btn-ghost btn-sm" onClick={() => { setReply(r.reply); setWriting(true); }}>{t(r.reply ? "homeAct.editReply" : "homeAct.reply")}</button></div>}
        </>
      )}
      {error && <p role="alert" style={{ margin: 0, color: "var(--yd-danger)", fontSize: 13 }}>{error}</p>}
    </article>
  );
}
