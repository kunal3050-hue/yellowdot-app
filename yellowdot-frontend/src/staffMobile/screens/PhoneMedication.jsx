/**
 * PhoneMedication.jsx — Medication Log as a phone screen: the doses still to
 * give, the ones done, and every current medicine. Display only;
 * pages/Medication.jsx owns the data and actions.
 */
import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, ClassSelect, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../components/PhoneUI";
import { GiveForm, MedicineDetails, Outcome, UndoBar, Withdrawn } from "../../pages/medication/MedicationParts";
import { courseText, doseClock } from "../../pages/medication/medTime";
import { dayText } from "../../pages/naps/napTime";

const TONE = { overdue: "md-late", due: "md-now" };

export default function PhoneMedication({
  loading, error, onRetry, classes, cls, onClass, search, onSearch, date, today, onDate,
  toGive, done, emptyToGive, emptyDone, nextLine, canRecord, giving, onGive, saving, onSave, onUndo,
  medicines, emptyMedicines, currentCount, showOld, onShowOld, viewing, onView, canStop, onStop, onPhoto, undo, onQuickUndo,
}) {
  const { t, i18n } = useTranslation("staff");
  const searchBox = useSearch(search, onSearch, t("naps.search"));
  const [view, setView] = useState("give");
  const [pickDay, setPickDay] = useState(false);
  const ready = !loading && !error;

  return (
    <div className="pu nt-phone">
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={CalendarDays} label={t("meds.chooseDay")} onClick={() => setPickDay(true)} pressed={date !== today} />
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <Chip label={t(date === today ? "meds.toGive" : "meds.notRecorded")} count={ready ? toGive.length : null} active={view === "give"} onClick={() => setView("give")} />
        <Chip label={t("meds.done")} count={ready ? done.length : null} active={view === "done"} onClick={() => setView("done")} />
        <Chip label={t("meds.medicines")} count={ready ? currentCount : null} active={view === "medicines"} onClick={() => setView("medicines")} />
        <ClassSelect classes={classes} value={cls} onChange={onClass} all="All" />
      </PhoneTools>

      {date !== today && view !== "medicines" && (
        <div className="nt-lead">
          <span className="nt-soft">{t("meds.showing", { date: dayText(date, i18n.language) })}</span>
          <button className="nt-link" onClick={() => onDate(today)}>{t("meds.today")}</button>
        </div>
      )}

      {loading ? <GhostList /> : error ? <Problem text={t("meds.loadFailed")} onRetry={onRetry} /> : view === "medicines" ? (
        <>
          <div className="nt-lead">
            <span />
            <button className="nt-link" onClick={onShowOld}>{t(showOld ? "meds.hideOld" : "meds.showOld")}</button>
          </div>
          {medicines.length === 0 ? <Empty>{emptyMedicines}</Empty> : (
            <ul className="pu-list">
              {medicines.map(m => (
                <li key={m.id} className="pu-row">
                  <Avatar name={m.name} photo={m.photo} />
                  <div className="md-info">
                    <div className="pu-name">{m.name}</div>
                    <span>{m.request.medicineName}, {m.request.dosage}</span>
                    <span className="md-hint">{m.request.times.map(doseClock).join(", ")} · {courseText(t, i18n.language, m.request, today)}</span>
                  </div>
                  <button className="pu-act pu-act--plain pu-act--end" onClick={() => onView(m.id)} aria-label={t("meds.viewFor", { name: m.name, medicine: m.request.medicineName })}>{t("meds.view")}</button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : view === "done" ? (
        done.length === 0 ? <Empty>{emptyDone}</Empty> : (
          <ul className="pu-list">
            {done.map(r => (
              <li key={r.doseId} className="pu-row md-dose">
                <div className="md-head"><b>{doseClock(r.time)}</b></div>
                <div className="md-line">
                  <Avatar name={r.name} photo={r.photo} />
                  <div className="md-info">
                    <div className="pu-name">{r.name}</div>
                    <span>{r.request.medicineName}, {r.request.dosage}</span>
                    <Outcome dose={r.dose} />
                    <Withdrawn row={r} />
                  </div>
                  {r.canUndo && canRecord && <button className="nt-link" style={{ minHeight: 44 }} onClick={() => onUndo(r)} aria-label={t("meds.undoFor", { name: r.name })}>{t("meds.undo")}</button>}
                </div>
              </li>
            ))}
          </ul>
        )
      ) : toGive.length === 0 ? (
        <Empty>{emptyToGive}{nextLine && <span style={{ display: "block", marginTop: 8, fontSize: 14 }}>{nextLine}</span>}</Empty>
      ) : (
        <ul className="pu-list">
          {toGive.map(r => (
            <li key={r.doseId} className="pu-row md-dose">
              <div className="md-head"><b>{doseClock(r.time)}</b>{r.standing && <span className={TONE[r.state] || "md-soon"}>{r.standing}</span>}</div>
              <div className="md-line">
                <Avatar name={r.name} photo={r.photo} />
                <div className="md-info">
                  <div className="pu-name">{r.name}</div>
                  <span>{r.request.medicineName}, {r.request.dosage}</span>
                  {r.request.instructions && <span className="md-hint">{r.request.instructions}</span>}
                  <Withdrawn row={r} />
                </div>
                {canRecord && (
                  <button className={`pu-act ${r.state === "upcoming" ? "pu-act--plain" : "md-due"}`} onClick={() => onGive(r.doseId)}
                    aria-label={t("meds.giveTo", { name: r.name, medicine: r.request.medicineName })}>{t("meds.give")}</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {undo && <div className="nt-foot"><UndoBar undo={undo} onUndo={onQuickUndo} /></div>}

      {giving && (
        <Sheet title={giving.name} onClose={() => onGive(null)}>
          <GiveForm key={giving.doseId} row={giving} saving={saving} onSave={onSave} onPhoto={onPhoto} />
        </Sheet>
      )}
      {viewing && (
        <Sheet title={viewing.name} onClose={() => onView(null)}>
          <MedicineDetails medicine={viewing} onPhoto={onPhoto} canStop={canStop} onStop={onStop} />
        </Sheet>
      )}
      {pickDay && (
        <Sheet title={t("meds.chooseDay")} onClose={() => setPickDay(false)}>
          <div className="pu-body">
            <input type="date" className="pu-field" aria-label={t("meds.day")} value={date} max={today}
              onChange={e => { if (e.target.value) { onDate(e.target.value); setPickDay(false); } }} />
          </div>
        </Sheet>
      )}
    </div>
  );
}
