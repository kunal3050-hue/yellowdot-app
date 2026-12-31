/**
 * MedicationParts.jsx — what the desktop and phone Medication Log share: the
 * form for giving a dose, a medicine's details, the Undo bar and small texts.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, FileText } from "lucide-react";
import { schoolToday } from "../../utils/schoolDate";
import medicationService, { schoolNowHHMM } from "../../services/medicationService";
import { clockText, dayText, onDay } from "../naps/napTime";
import { doseClock } from "./medTime";
import "../naps/naps.css";
import "./medication.css";

export function Allergy({ text }) {
  const { t } = useTranslation("staff");
  if (!text) return null;
  return <p className="md-allergy"><AlertTriangle size={16} aria-hidden="true" /><span>{t("meds.allergy", { text })}</span></p>;
}

/** Records withdrawn from this dose, so nobody gives a withdrawn "given" again unknowingly. */
export function Withdrawn({ row }) {
  const { t } = useTranslation("staff");
  return (row.undos || []).map(u => (
    <span key={u.id} className="md-withdrawn">
      {t("meds.withdrawn", {
        was: t(u.previousStatus === "given" ? "meds.given" : "meds.notGiven").toLowerCase(),
        by: u.recordedByName ? t("meds.by", { name: u.recordedByName }) : "",
        at: u.recordedAt ? t("meds.at", { time: clockText(u.recordedAt) }) : "",
        undoneBy: u.undoneByName ? t("meds.by", { name: u.undoneByName }) : "",
        reason: u.reason,
      })}
    </span>
  ));
}

/** "Given at 1:10 pm by Priya: took it with water" */
export function Outcome({ dose }) {
  const { t } = useTranslation("staff");
  const given = dose.status === "given";
  return (
    <span className={given ? "md-good" : "md-bad"}>
      {t(dose.recordedByName ? "meds.recordedBy" : "meds.recorded", {
        state: t(given ? "meds.given" : "meds.notGiven"), time: clockText(dose.givenAt || dose.recordedAt), name: dose.recordedByName,
      })}{dose.note ? `: ${dose.note}` : ""}
    </span>
  );
}

function Prescription({ request, onOpen }) {
  const { t } = useTranslation("staff");
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    medicationService.getPrescription(request.id).then(r => live && setSrc(r.photo || ""), () => {});
    return () => { live = false; };
  }, [request.id]);
  return (
    <button type="button" className="md-rx" onClick={() => onOpen(request, src)}>
      {src ? <img src={src} alt="" /> : <FileText size={26} aria-hidden="true" />}
      {t("meds.prescription")}
    </button>
  );
}

function Medicine({ request, onPhoto }) {
  return (
    <div className="md-medicine">
      <div>
        <b>{request.medicineName}</b>
        <strong>{request.dosage}</strong>
        {request.instructions && <span>{request.instructions}</span>}
      </div>
      {request.hasPrescription && <Prescription key={request.id} request={request} onOpen={onPhoto} />}
    </div>
  );
}

/** `onSave({ status, note, givenAt? })`: the time is sent only if it was changed or has to be given. */
export function GiveForm({ row, saving, onSave, onPhoto }) {
  const { t } = useTranslation("staff");
  // On an earlier day nobody can guess the time, so staff enter it.
  const [opened] = useState(() => (row.date === schoolToday() ? schoolNowHHMM() : ""));
  const [time, setTime]         = useState(opened);
  const [note, setNote]         = useState("");
  const [skipping, setSkipping] = useState(false);
  const [reason, setReason]     = useState("");
  const future = !!time && time !== opened && onDay(row.date, time) > new Date().toISOString();

  function submit(e) {
    e.preventDefault();
    if (saving) return;
    if (skipping) { if (reason.trim()) onSave({ status: "skipped", note: reason.trim() }); return; }
    if (time && !future) onSave({ status: "given", note: note.trim(), ...(time !== opened && { givenAt: time }) });
  }

  return (
    <form className="nt-wake" onSubmit={submit}>
      <p className="nt-soft">{[row.cls, t("meds.doseAt", { time: doseClock(row.time) })].filter(Boolean).join(", ")}</p>
      <Allergy text={row.allergy} />
      {row.undos?.length > 0 && <div><Withdrawn row={row} /></div>}
      <Medicine request={row.request} onPhoto={onPhoto} />
      {skipping ? (
        <label key="why">
          {t("meds.whyNot")}
          <input type="text" autoFocus value={reason} maxLength={200} placeholder={t("meds.skippedPh")} onChange={e => setReason(e.target.value)} />
        </label>
      ) : (
        <>
          <label key="time">{t("meds.timeGiven")}<input type="time" required value={time} onChange={e => setTime(e.target.value)} /></label>
          {future && <p className="nt-problem" role="alert">{t("naps.future")}</p>}
          <label key="note">
            <span>{t("naps.note")} <i>{t("naps.optional")}</i></span>
            <input type="text" value={note} maxLength={200} placeholder={t("meds.givenPh")} onChange={e => setNote(e.target.value)} />
          </label>
        </>
      )}
      {skipping ? (
        <div className="nt-acts" key="skip">
          <button type="button" className="nt-btn" disabled={saving} onClick={() => setSkipping(false)}>{t("meds.back")}</button>
          <button type="submit" className="nt-btn nt-btn--main" disabled={saving || !reason.trim()}>{saving ? t("form.saving") : t("meds.recordNotGiven")}</button>
        </div>
      ) : (
        <div className="nt-acts" key="give">
          <button type="button" className="nt-btn" disabled={saving} onClick={() => setSkipping(true)}>{t("meds.notGiven")}</button>
          <button type="submit" className="nt-btn nt-btn--main" disabled={saving || !time || future}>{saving ? t("form.saving") : t("meds.given")}</button>
        </div>
      )}
    </form>
  );
}

/** Everything the parent asked for, and the way to stop it. */
export function MedicineDetails({ medicine, onPhoto, canStop, onStop }) {
  const { t, i18n } = useTranslation("staff");
  const { request: r } = medicine;
  const day = d => dayText(d, i18n.language);
  const facts = [
    [t("meds.times"), r.times.map(doseClock).join(", ")],
    [t("meds.dates"), r.startDate === r.endDate ? day(r.startDate) : `${day(r.startDate)} – ${day(r.endDate)}`],
    [t("meds.givenFor"), r.reason],
    [t("meds.askedBy"), r.requestedByName],
    [t("meds.stopped"), r.status === "cancelled" && ([r.cancelledByName, r.cancelReason].filter(Boolean).join(": ") || day(r.cancelledAt.slice(0, 10)))],
  ].filter(([, value]) => value);
  return (
    <div className="nt-wake md-details">
      {medicine.cls && <p className="nt-soft">{medicine.cls}</p>}
      <Allergy text={medicine.allergy} />
      <Medicine request={r} onPhoto={onPhoto} />
      <dl>{facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      {canStop && medicine.current && <button className="nt-btn md-stop" onClick={() => onStop(r)}>{t("meds.stopMedicine")}</button>}
    </div>
  );
}

export function UndoBar({ undo, onUndo }) {
  const { t } = useTranslation("staff");
  return (
    <div className="nt-undo" role="status">
      <span>{t(undo.status === "given" ? "meds.givenTo" : "meds.notGivenTo", { name: undo.name })}</span>
      <button onClick={onUndo}>{t("meds.undo")}</button>
    </div>
  );
}
