/**
 * PaperSlipDialog.jsx — record the answer on a paper slip a parent sent back.
 * Used by the desktop tracker and the staff phone sheet.
 *
 * The server refuses it once the parent has answered in the app (their answer
 * stands), and the parent is told what was recorded and can still answer in
 * the app. Required questions are recorded as far as the slip answers them.
 * A photo of the slip is optional, kept with the record.
 */
import { useState } from "react";
import { Camera, X } from "lucide-react";
import { Button, Modal, Input } from "../../components/ui";
import consentFormService, { consentError } from "../../services/consentFormService";
import { shrinkPhoto } from "../../utils/shrinkPhoto";
import { useTranslation } from "react-i18next";

export default function PaperSlipDialog({ form, row, onClose, onSaved, toast }) {
  const { t } = useTranslation("staff");
  const prior = row.response?.signedVia === "paper" ? row.response : null;
  const [decision, setDecision] = useState(prior?.decision || "");
  const [answers, setAnswers]   = useState(prior?.answers || {});
  const [signedName, setName]   = useState(prior?.signedName || "");
  const [photo, setPhoto]       = useState("");
  const [busy, setBusy]         = useState(false);
  const [problem, setProblem]   = useState("");

  const setAnswer = (id, v) => setAnswers(a => ({ ...a, [id]: v }));
  const ready = decision && signedName.trim().length >= 2 && !busy;

  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try { setPhoto(await shrinkPhoto(file)); setProblem(""); }
    catch (err) { setProblem(err.message); }
  }

  async function save() {
    setBusy(true); setProblem("");
    try {
      await consentFormService.recordPaper(form.id, {
        studentId: row.studentId, decision, signedName,
        answers: decision === "agreed" ? answers : {},
        ...(photo ? { slipPhoto: photo } : {}),
      });
      toast?.(t("slip.recorded", { name: row.studentName }), "success");
      onSaved();
    } catch (err) { setProblem(consentError(err, t("slip.failed"))); }
    finally { setBusy(false); }
  }

  return (
    <Modal
      isOpen onClose={() => !busy && onClose()} title={t(prior ? "slip.titleCorrect" : "slip.titleRecord", { name: row.studentName })}
      footer={<div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button variant="ghost" onClick={onClose} disabled={busy}>{t("form.cancel")}</Button>
        <Button variant="primary" loading={busy} disabled={!ready} onClick={save}>{prior ? t("slip.saveCorrection") : t("slip.record")}</Button>
      </div>}
    >
      <div style={{ display: "grid", gap: 14 }}>
        <p style={note}>Enter what the parent wrote on “{form.title}”. Keep the paper slip on file.</p>

        <fieldset style={plain}>
          <legend style={label}>{t("slip.says")}</legend>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Choice on={decision === "agreed"} onClick={() => setDecision("agreed")}>{t("slip.agreed")}</Choice>
            {form.allowDecline && <Choice on={decision === "declined"} onClick={() => setDecision("declined")}>{t("slip.declined")}</Choice>}
          </div>
        </fieldset>

        {decision === "agreed" && form.questions.map(q => (
          <div key={q.id}>
            <div style={label}>{q.label}{q.required ? "" : " (optional)"}</div>
            {q.type === "yes_no" ? (
              <div style={{ display: "flex", gap: 8 }}>
                <Choice on={answers[q.id] === "yes"} onClick={() => setAnswer(q.id, "yes")}>{t("slip.yes")}</Choice>
                <Choice on={answers[q.id] === "no"} onClick={() => setAnswer(q.id, "no")}>{t("slip.no")}</Choice>
                {answers[q.id] && <Button size="xs" variant="ghost" onClick={() => setAnswer(q.id, "")}>{t("slip.notAnswered")}</Button>}
              </div>
            ) : q.type === "choice" ? (
              <select className="yd-input" aria-label={q.label} value={answers[q.id] || ""} onChange={e => setAnswer(q.id, e.target.value)}>
                <option value="">{t("slip.notAnswered")}</option>
                {q.options.map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            ) : (
              <input className="yd-input" aria-label={q.label} maxLength={500} value={answers[q.id] || ""} onChange={e => setAnswer(q.id, e.target.value)} />
            )}
          </div>
        ))}

        <Input label={t("slip.signedName")} value={signedName} maxLength={80} onChange={e => setName(e.target.value)}
          placeholder={t("slip.signedPh")} />

        <div>
          <div style={label}>{t("slip.photo")}</div>
          {photo ? (
            <div style={{ position: "relative", display: "inline-block" }}>
              <img src={photo} alt={t("slip.photoAlt")} style={{ maxWidth: "100%", maxHeight: 180, borderRadius: 8, border: "1px solid var(--yd-border)" }} />
              <button type="button" onClick={() => setPhoto("")} aria-label={t("slip.removePhoto")} style={removeBtn}><X size={14} /></button>
            </div>
          ) : (
            <label style={photoBtn}>
              <Camera size={15} /> {t("slip.takePhoto")}
              <input type="file" accept="image/*" capture="environment" onChange={pick} style={{ display: "none" }} />
            </label>
          )}
          {prior?.hasSlipPhoto && !photo && <div style={note}>{t("slip.photoRemoved")}</div>}
        </div>

        {problem && <div role="alert" style={{ color: "var(--yd-danger)", fontSize: 13 }}>{problem}</div>}
      </div>
    </Modal>
  );
}

function Choice({ on, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} style={{
      padding: "7px 14px", borderRadius: 99, fontSize: 13, fontWeight: 600, cursor: "pointer",
      border: `1.5px solid ${on ? "var(--yd-charcoal)" : "var(--yd-border)"}`,
      background: on ? "var(--yd-yellow-light)" : "var(--yd-bg)", color: "var(--yd-charcoal)",
    }}>{children}</button>
  );
}

const plain = { border: 0, padding: 0, margin: 0 };
const label = { fontSize: 13, fontWeight: 600, color: "var(--yd-charcoal)", marginBottom: 6 };
const note = { fontSize: 13, color: "var(--yd-text-soft)", margin: 0 };
const photoBtn = {
  display: "inline-flex", alignItems: "center", gap: 6, padding: "8px 12px", borderRadius: 8, cursor: "pointer",
  border: "1px dashed var(--yd-border)", fontSize: 13, color: "var(--yd-charcoal)",
};
const removeBtn = {
  position: "absolute", top: 4, right: 4, width: 24, height: 24, borderRadius: 99, border: 0, cursor: "pointer",
  background: "rgba(0,0,0,.6)", color: "#fff", display: "grid", placeItems: "center",
};
