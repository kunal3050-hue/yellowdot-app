/**
 * ActivityForm.jsx — write or change one home activity, with its worksheets.
 * Used in a dialog on a computer and in a sheet on the phone, so its words are
 * translated. Worksheets picked for a new activity upload once it is saved.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FileText, Paperclip, X } from "lucide-react";
import homeActivityService, { homeActivityError } from "../../services/homeActivityService";
import { AREAS } from "../lessonPlans/lessonMeta";
import { labelFor } from "../../i18n/values";

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
const label = { display: "grid", gap: 4, fontSize: 13, fontWeight: 600, color: "var(--yd-text-muted)" };
const input = { width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", color: "var(--yd-charcoal)", font: "inherit", fontSize: 16, fontWeight: 400 };

export default function ActivityForm({ activity, classId, week, maxFiles = 3, onCancel, onSaved }) {
  const { t } = useTranslation("staff");
  const [d, setD] = useState(() => ({
    title: activity?.title || "", learningArea: activity?.learningArea || "", durationMins: activity?.durationMins || "",
    materials: activity?.materials || "", steps: activity?.steps || "",
  }));
  const [saved, setSaved] = useState(activity || null);   // on the server; a retry after a failed upload must not add it twice
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k, v) => setD(p => ({ ...p, [k]: v }));
  const files = saved?.files || [];
  const room = maxFiles - files.length - picked.length;

  const pick = e => {
    const list = [...(e.target.files || [])].slice(0, room);
    e.target.value = "";
    setPicked(p => [...p, ...list]);
  };

  const save = async e => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      let act = saved?.id
        ? await homeActivityService.update(saved.id, d)
        : await homeActivityService.create({ ...d, classId, week });
      setSaved(act);
      let left = picked;
      for (const file of picked) {
        act = await homeActivityService.addFile(act.id, file);
        left = left.slice(1);
        setSaved(act); setPicked(left);
      }
      onSaved(act);
    } catch (err) { setError(homeActivityError(err, t("homeAct.saveFailed"))); }
    finally { setBusy(false); }
  };

  const dropFile = async f => {
    setBusy(true); setError("");
    try { setSaved(await homeActivityService.removeFile(saved.id, f.id)); }
    catch (err) { setError(homeActivityError(err, t("homeAct.saveFailed"))); }
    finally { setBusy(false); }
  };

  return (
    <form onSubmit={save} style={{ display: "grid", gap: 14 }}>
      {activity?.status === "sent" && <p style={{ margin: 0, fontSize: 13, color: "var(--yd-text-muted)" }}>{t("homeAct.sentEditNote")}</p>}
      <label style={label}>{t("homeAct.name")}
        <input style={input} value={d.title} maxLength={120} required onChange={e => set("title", e.target.value)} />
      </label>
      <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 10 }}>
        <label style={label}>{t("homeAct.area")}
          <select style={input} value={d.learningArea} onChange={e => set("learningArea", e.target.value)}>
            <option value="">{t("homeAct.noArea")}</option>
            {AREAS.map(a => <option key={a.id} value={a.id}>{a.emoji} {labelFor("area", a.id, a.label)}</option>)}
          </select>
        </label>
        <label style={label}>{t("homeAct.minutes")}
          <input style={input} type="number" inputMode="numeric" min={1} max={240} value={d.durationMins} onChange={e => set("durationMins", e.target.value)} />
        </label>
      </div>
      <label style={label}>{t("homeAct.materials")}
        <input style={input} value={d.materials} maxLength={500} placeholder={t("homeAct.materialsHint")} onChange={e => set("materials", e.target.value)} />
      </label>
      <label style={label}>{t("homeAct.steps")}
        <textarea style={{ ...input, resize: "vertical" }} rows={5} value={d.steps} maxLength={3000} required placeholder={t("homeAct.stepsHint")} onChange={e => set("steps", e.target.value)} />
      </label>

      <div style={{ ...label, gap: 8 }}>
        {t("homeAct.worksheets")}
        {files.map(f => <FileRow key={f.id} name={f.fileName} removeLabel={t("homeAct.removeFile", { name: f.fileName })} disabled={busy} onRemove={() => dropFile(f)} />)}
        {picked.map((f, i) => <FileRow key={`${f.name}-${i}`} name={f.name} removeLabel={t("homeAct.removeFile", { name: f.name })} disabled={busy} onRemove={() => setPicked(p => p.filter((_, j) => j !== i))} />)}
        {room > 0 && (
          <label style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 44, padding: "0 14px", borderRadius: 10, border: "1.5px dashed var(--yd-border)", cursor: "pointer", color: "var(--yd-charcoal)" }}>
            <Paperclip size={16} aria-hidden="true" /> {t("homeAct.addFile", { count: room })}
            <input type="file" accept={ACCEPT} multiple onChange={pick} disabled={busy} style={{ position: "absolute", width: 1, height: 1, opacity: 0 }} />
          </label>
        )}
      </div>

      {error && <p role="alert" style={{ margin: 0, color: "var(--yd-danger)", fontSize: 14 }}>{error}</p>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>{t("common:actions.cancel")}</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "…" : t("common:actions.save")}</button>
      </div>
    </form>
  );
}

function FileRow({ name, removeLabel, onRemove, disabled }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 44, padding: "0 4px 0 12px", borderRadius: 10, background: "var(--yd-soft)", color: "var(--yd-charcoal)", fontWeight: 500 }}>
      <FileText size={16} aria-hidden="true" />
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
      <button type="button" onClick={onRemove} disabled={disabled} aria-label={removeLabel} style={{ width: 40, height: 40, border: 0, background: "none", cursor: "pointer", color: "var(--yd-text-muted)", display: "grid", placeItems: "center" }}><X size={16} /></button>
    </span>
  );
}
