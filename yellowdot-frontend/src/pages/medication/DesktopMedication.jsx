/**
 * DesktopMedication.jsx — Medication Log on a desktop or tablet: the doses to
 * give beside the ones done, and every current medicine below. Display only;
 * pages/Medication.jsx owns the data and actions.
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Button, Drawer, PageHeader } from "../../components/ui";
import ChildFace from "../../components/ui/ChildFace";
import { avatarGradient, initials } from "../gateRegister/helpers";
import { addDays } from "../lessonPlans/lessonMeta";
import { dayText } from "../naps/napTime";
import { GiveForm, MedicineDetails, Outcome, UndoBar, Withdrawn } from "./MedicationParts";
import { courseText, doseClock } from "./medTime";
import "../gateRegister/desktopRegister.css";

const TONE = { overdue: "md-late", due: "md-now" };

function Face({ name, photo }) {
  return <span className="gd-ava" style={{ background: avatarGradient(name) }} aria-hidden="true"><ChildFace photo={photo}>{initials(name)}</ChildFace></span>;
}

/** The form opens under its row, so the rest of the page stays in view. */
function GivePanel({ row, onClose, ...form }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.scrollIntoView({ block: "nearest" });
    ref.current.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="nt-pop" role="dialog" aria-label={row.name} tabIndex={-1} style={{ outline: "none" }} ref={ref}>
      <div style={{ display: "flex", justifyContent: "space-between" }}>
        <h3>{row.name}</h3>
        <CloseButton onClose={onClose} />
      </div>
      <GiveForm row={row} {...form} />
    </div>
  );
}

function CloseButton({ onClose }) {
  const { t } = useTranslation("staff");
  return <button className="gd-more" style={{ margin: "-8px -8px 0 0" }} onClick={onClose} aria-label={t("common:actions.close")}><X size={17} /></button>;
}

function DayPicker({ date, today, onDate }) {
  const { t, i18n } = useTranslation("staff");
  const label = dayText(date, i18n.language);
  return (
    <div className="md-day">
      <button onClick={() => onDate(addDays(date, -1))} aria-label={t("meds.dayBefore")}><ChevronLeft size={17} /></button>
      <span className="md-date">{date === today ? `${t("meds.today")}, ${label}` : label}
        <input type="date" aria-label={t("meds.chooseDay")} value={date} max={today} onChange={e => e.target.value && onDate(e.target.value)} />
      </span>
      <button onClick={() => onDate(addDays(date, 1))} disabled={date >= today} aria-label={t("meds.dayAfter")}><ChevronRight size={17} /></button>
    </div>
  );
}

export default function DesktopMedication({
  loading, error, onRetry, classes, cls, onClass, search, onSearch, date, today, onDate,
  toGive, done, nothingDue, emptyToGive, emptyDone, nextLine, canRecord, giving, onGive, saving, onSave, onUndo,
  medicines, emptyMedicines, currentCount, showOld, onShowOld, viewing, onView, canStop, onStop, onPhoto, undo, onQuickUndo,
}) {
  const { t, i18n } = useTranslation("staff");

  return (
    <div className="gd nt md">
      <PageHeader
        title={t("meds.title")}
        actions={
          <div className="gd-tools nt-tools">
            <div className="gd-search">
              <Search size={16} aria-hidden="true" />
              <input value={search} onChange={e => onSearch(e.target.value)} placeholder={t("naps.search")} aria-label={t("naps.search")} />
              {search && <button onClick={() => onSearch("")} aria-label={t("naps.clearSearch")}><X size={14} /></button>}
            </div>
            {classes.length > 1 && (
              <select value={cls} onChange={e => onClass(e.target.value)} aria-label={t("ui.class")}>
                <option value="All">{t("ui.allClasses")}</option>
                {classes.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <DayPicker date={date} today={today} onDate={onDate} />
          </div>
        }
      />

      {error ? (
        <div className="gd-empty" role="alert">
          <p>{t("meds.loadFailed")}</p>
          <Button variant="outline" size="md" onClick={onRetry}>{t("common:actions.retry")}</Button>
        </div>
      ) : (
        <div aria-busy={loading}>
          <div className="nt-cols">
            {nothingDue ? (
              <section className="nt-card">
                <div className="nt-none"><b>{emptyToGive}</b>{nextLine && <span>{nextLine}</span>}</div>
              </section>
            ) : (
              <>
                <section className="nt-card" aria-labelledby="md-give">
                  <div className="nt-head"><h2 id="md-give">{t(date === today ? "meds.toGive" : "meds.notRecorded")} <span>{loading ? "–" : toGive.length}</span></h2></div>
                  {loading ? <Ghosts /> : toGive.length === 0 ? <p className="nt-none">{emptyToGive}</p> : (
                    <ul className="nt-rows">
                      {toGive.map(r => {
                        const open = giving?.doseId === r.doseId;
                        return (
                          <li key={r.doseId} className={open ? "nt-row nt-row--open" : "nt-row"}>
                            <div className="md-time">{doseClock(r.time)}{r.standing && <span className={TONE[r.state] || "md-soon"}>{r.standing}</span>}</div>
                            <Face name={r.name} photo={r.photo} />
                            <div className="md-who"><div className="gd-name">{r.name}</div><div className="gd-meta">{r.cls}</div></div>
                            <div className="md-what">
                              <b>{r.request.medicineName}, {r.request.dosage}</b>
                              {r.request.instructions && <span className="md-hint">{r.request.instructions}</span>}
                              <Withdrawn row={r} />
                            </div>
                            {canRecord && (
                              <button className={`gd-act${r.state === "upcoming" ? "" : " gd-act--due"}`} aria-expanded={open} disabled={saving}
                                onClick={() => onGive(open ? null : r.doseId)} aria-label={t("meds.giveTo", { name: r.name, medicine: r.request.medicineName })}>{t("meds.give")}</button>
                            )}
                            {open && <GivePanel key={r.doseId} row={r} saving={saving} onSave={onSave} onPhoto={onPhoto} onClose={() => onGive(null)} />}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className="nt-card" aria-labelledby="md-done">
                  <div className="nt-head"><h2 id="md-done">{t("meds.done")} <span>{loading ? "–" : done.length}</span></h2></div>
                  {loading ? <Ghosts /> : done.length === 0 ? <p className="nt-none">{emptyDone}</p> : (
                    <ul className="nt-rows">
                      {done.map(r => (
                        <li key={r.doseId} className="nt-row">
                          <div className="md-time" style={{ flexBasis: 74 }}>{doseClock(r.time)}</div>
                          <Face name={r.name} photo={r.photo} />
                          <div className="md-what">
                            <b>{r.name}</b>
                            <span className="md-hint">{r.request.medicineName}, {r.request.dosage}</span>
                            <Outcome dose={r.dose} />
                            <Withdrawn row={r} />
                          </div>
                          {r.canUndo && canRecord && <button className="nt-link" onClick={() => onUndo(r)} aria-label={t("meds.undoFor", { name: r.name })}>{t("meds.undo")}</button>}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>

          <section className="nt-card md-medicines" aria-labelledby="md-current">
            <div className="nt-head">
              <h2 id="md-current">{t("meds.current")} <span>{loading ? "–" : currentCount}</span></h2>
              {!loading && <button className="nt-link" onClick={onShowOld}>{t(showOld ? "meds.hideOld" : "meds.showOld")}</button>}
            </div>
            {loading ? <Ghosts /> : medicines.length === 0 ? <p className="nt-none">{emptyMedicines}</p> : (
              <ul className="nt-rows">
                {medicines.map(m => (
                  <li key={m.id} className="nt-row">
                    <Face name={m.name} photo={m.photo} />
                    <div className="md-who"><div className="gd-name">{m.name}</div><div className="gd-meta">{m.cls}</div></div>
                    <div className="md-what"><b>{m.request.medicineName}, {m.request.dosage}</b></div>
                    <div className="md-times">{m.request.times.map(doseClock).join(", ")}</div>
                    <div className="md-until">{courseText(t, i18n.language, m.request, today)}</div>
                    <button className="gd-act" onClick={() => onView(m.id)} aria-label={t("meds.viewFor", { name: m.name, medicine: m.request.medicineName })}>{t("meds.view")}</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {undo && <div className="nt-float"><UndoBar undo={undo} onUndo={onQuickUndo} /></div>}

      <Drawer isOpen={!!viewing} onClose={() => onView(null)} width={440} title={viewing?.name || ""}>
        {viewing && <MedicineDetails medicine={viewing} onPhoto={onPhoto} canStop={canStop} onStop={onStop} />}
      </Drawer>
    </div>
  );
}

function Ghosts() {
  return <ul className="nt-rows" aria-hidden="true">{Array.from({ length: 3 }, (_, i) => <li key={i} className="nt-row gd-row--ghost"><span className="gd-ava" /><span className="gd-bar" /></li>)}</ul>;
}
