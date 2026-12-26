/**
 * SendInForm.jsx — an employee sends in a training they did elsewhere, with
 * its certificate. The office confirms it before it counts. Used on the
 * computer and the phone.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Input, Select } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import { FILE_ACCEPT, MAX_CERT_BYTES, errorBox, localToday, muted } from "./trainingMeta";

export default function SendInForm({ trainings, trainingId = "", onDone, toast }) {
  const { t } = useTranslation("staff");
  const [f, setF] = useState({ trainingId, completedOn: "", expiresOn: "", provider: "" });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = key => e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); };
  const needsFile = !!trainings.find(x => x.id === f.trainingId)?.certificateRequired;

  const pick = e => {
    const chosen = e.target.files?.[0] || null;
    setError("");
    if (chosen && chosen.size > MAX_CERT_BYTES) { setError(t("training.fileTooBig")); e.target.value = ""; setFile(null); return; }
    setFile(chosen);
  };
  const save = async () => {
    setBusy(true); setError("");
    let record = null;
    try {
      record = await trainingService.sendIn(f);
      if (file) await trainingService.uploadCertificate(record.id, file);
      toast(t("training.sent"), "success");
      onDone();
    } catch (e) {
      // A record without its certificate would look finished: take it back so Send can be pressed again.
      if (record) await trainingService.takeBack(record.id).catch(() => {});
      setError(trainingError(e, t("training.saveFailed")));
      setBusy(false);
    }
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      {error && <div style={{ ...errorBox, margin: 0 }} role="alert">{error}</div>}
      <Select label={t("training.which")} id="si-training" value={f.trainingId} placeholder={t("training.pick")} options={trainings.map(x => ({ value: x.id, label: x.name }))} onChange={set("trainingId")} />
      <Input label={t("training.completedOn")} id="si-done" type="date" max={localToday()} value={f.completedOn} onChange={set("completedOn")} />
      <Input label={t("training.expiresOnOptional")} id="si-exp" type="date" value={f.expiresOn} onChange={set("expiresOn")} />
      <Input label={t("training.provider")} id="si-prov" maxLength={120} value={f.provider} onChange={set("provider")} />
      <div>
        <label className="yd-label" htmlFor="si-file" style={{ display: "block", marginBottom: 6 }}>{needsFile ? t("training.certificateNeeded") : t("training.certificateOptional")}</label>
        <input id="si-file" type="file" accept={FILE_ACCEPT} onChange={pick} style={{ fontSize: 14, maxWidth: "100%" }} />
      </div>
      <p style={{ ...muted, margin: 0 }}>{t("training.officeChecks")}</p>
      <Button variant="primary" loading={busy} disabled={!f.trainingId || !f.completedOn || (needsFile && !file)} onClick={save}>{t("training.send")}</Button>
    </div>
  );
}
