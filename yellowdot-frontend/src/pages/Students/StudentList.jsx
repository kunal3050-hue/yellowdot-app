/**
 * StudentList.jsx — the Students page on a desktop or tablet: every child on one
 * line, with a quick view beside the list. Display only; pages/Students owns the
 * data and actions.
 */
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Phone, Search, TriangleAlert, UserPlus, X } from "lucide-react";
import { Button, PageHeader } from "../../components/ui";
import ChildFace from "../../components/ui/ChildFace";
import { runExport } from "../../components/ui/DataTable/dataTableExport";
import { telLink } from "../../utils/phoneLinks";
import { schoolToday } from "../../utils/schoolDate";
import { avatarGradient, initials } from "../gateRegister/helpers";
import useClickOutside from "./hooks/useClickOutside";
import { calcAge } from "./shared";
import { VIEWS, allergyOf, firstName, idOf, isActive, missingOf, parentNames, parentsOf, todayOf, todayText } from "./studentView";
import StudentQuickView from "./StudentQuickView";
import "../gateRegister/desktopRegister.css";
import "../naps/naps.css";
import "./students.css";

function downloadList(rows, allergies) {
  const col = (label, key, exportValue) => ({ label, key, exportValue });
  runExport("csv", rows, [
    col("Name", "Student_Name"), col("ID", "Student_ID"), col("Class", "Class"), col("Birthday", "DOB"),
    col("Status", "Status"),
    col("Allergies", "allergies", (_, s) => ({ has: allergyOf(s, allergies).text, none: "None" })[allergyOf(s, allergies).state] || ""),
    col("Father", "Father_Name"), col("Father's phone", "Father_WhatsApp"),
    col("Mother", "Mother_Name"), col("Mother's phone", "Mother_WhatsApp"),
    col("Joined", "Admission_Date"),
  ], { filename: `students-${schoolToday()}` });
}

/** Numbers to ring, in a small menu: a desktop often cannot dial by itself. */
function CallMenu({ student }) {
  const { t } = useTranslation("staff");
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useClickOutside(ref, () => setOpen(false));
  const numbers = parentsOf(student).filter(p => p.phone);

  return (
    <div className="gd-more-wrap st-call" ref={ref} onClick={e => e.stopPropagation()}
      onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}>
      <button className="st-icon" disabled={!numbers.length} aria-expanded={open} onClick={() => setOpen(o => !o)}
        aria-label={t("students.callParentsOf", { name: student.Student_Name })}><Phone size={17} /></button>
      {open && (
        <div className="gd-menu st-menu">
          {numbers.map(p => (
            <a key={p.role} href={telLink(p.phone)}><b>{p.name || t(`studentForm.${p.role}`)}</b><span>{t(`studentForm.${p.role}`)} · {p.phone}</span></a>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ s, open, showMissing, allergies, register, onPeek }) {
  const { t } = useTranslation("staff");
  const allergy = allergyOf(s, allergies);
  // The allergy column already says when that answer is missing.
  const others = showMissing ? missingOf(s, allergies).filter(m => m !== "allergies") : [];
  const today = isActive(s) ? todayOf(s, register) : null;
  return (
    <li className={`st-row${open ? " st-row--open" : ""}`} onClick={onPeek}>
      <span className="gd-ava" style={{ background: avatarGradient(s.Student_Name) }} aria-hidden="true">
        <ChildFace photo={s.Profile_Image}>{initials(s.Student_Name)}</ChildFace>
      </span>
      <div className="st-who">
        <button className="st-name" aria-expanded={open} onClick={e => { e.stopPropagation(); onPeek(); }}>{s.Student_Name}</button>
        <span className="st-soft">{[s.DOB && calcAge(s.DOB), s.Class].filter(Boolean).join(" · ")}</span>
        {others.length > 0 && <span className="st-line st-warn">{t("students.stillNeeded")} {others.map(m => t(`students.missing.${m}`)).join(", ")}</span>}
      </div>
      {isActive(s)
        ? <span className={`st-today st-today--${today?.state || "none"}`}>{todayText(today, t)}</span>
        : <span className="st-today st-today--none">{t(`studentForm.statuses.${s.Status}`)}</span>}
      <span className="st-allergy">
        {allergy.state === "has" ? <span className="st-bad"><TriangleAlert size={15} aria-hidden="true" />{allergy.text}</span>
          : allergy.state === "none" ? <span className="st-soft">{t("students.noAllergies")}</span>
          : allergy.state === "unanswered" ? <span className="st-warn">{t("students.notFilled")}</span> : "–"}
      </span>
      <span className="st-parents">{parentNames(s)}</span>
      <CallMenu student={s} />
    </li>
  );
}

export default function StudentList({
  loading, failed, onRetry, rows, counts, classes, filters, onFilters, allergies, register,
  peek, onPeek, onOpen, onAdd, onEdit, onDelete, onMarkLeft, onBringBack,
}) {
  const { t } = useTranslation("staff");
  const { view, cls, search } = filters;
  const waiting = loading && !rows.length;

  return (
    <div className="gd nt st">
      <PageHeader
        title={t("students.title")}
        actions={
          <div className="gd-tools nt-tools">
            <div className="gd-search">
              <Search size={16} aria-hidden="true" />
              <input value={search} onChange={e => onFilters({ search: e.target.value })} placeholder={t("students.search")} aria-label={t("students.search")} />
              {search && <button onClick={() => onFilters({ search: "" })} aria-label={t("naps.clearSearch")}><X size={14} /></button>}
            </div>
            {classes.length > 1 && (
              <select value={cls} onChange={e => onFilters({ cls: e.target.value })} aria-label={t("ui.class")}>
                <option value="">{t("ui.allClasses")}</option>
                {classes.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            <Button variant="outline" size="md" disabled={!rows.length} onClick={() => downloadList(rows, allergies)}>{t("students.download")}</Button>
            {onAdd && <Button variant="primary" size="md" leftIcon={<UserPlus size={16} />} onClick={onAdd}>{t("students.add")}</Button>}
          </div>
        }
      />

      <div className="st-views" role="group" aria-label={t("students.title")}>
        {VIEWS.map(v => (
          <button key={v} aria-pressed={view === v} onClick={() => onFilters({ view: v })}>
            {t(`students.views.${v}`)} <b className={v === "missing" && counts[v] ? "st-warn" : undefined}>{waiting || (failed && !rows.length) ? "–" : counts[v]}</b>
          </button>
        ))}
      </div>

      {failed && !rows.length ? (
        <div className="gd-empty" role="alert">
          <p>{t("students.loadFailed")}</p>
          <Button variant="outline" size="md" onClick={onRetry}>{t("common:actions.retry")}</Button>
        </div>
      ) : (
        <div className={`st-cols${peek ? " st-cols--open" : ""}`}>
          <div className="st-main" aria-busy={loading}>
            {waiting ? (
              <ul className="st-list" aria-label={t("ui.loading")}>
                {Array.from({ length: 8 }, (_, i) => <li key={i} className="st-row gd-row--ghost"><span className="gd-ava" /><span className="gd-bar" /></li>)}
              </ul>
            ) : !rows.length ? (
              <div className="gd-empty"><p>{t(search || cls ? "students.noMatch" : `students.empty.${view}`)}</p></div>
            ) : (
              <>
                <div className="st-head" aria-hidden="true">
                  <span className="st-head-who">{t("students.cols.child")}</span>
                  <span className="st-today">{t("students.cols.today")}</span>
                  <span className="st-allergy">{t("students.cols.allergies")}</span>
                  <span className="st-parents">{t("students.cols.parents")}</span>
                </div>
                <ul className="st-list">
                  {rows.map(s => (
                    <Row key={idOf(s)} s={s} open={peek === s} showMissing={view === "missing"} allergies={allergies} register={register}
                      onPeek={() => onPeek(peek === s ? null : idOf(s))} />
                  ))}
                </ul>
              </>
            )}
          </div>
          {peek && (
            <StudentQuickView
              key={idOf(peek)} student={peek} allergies={allergies} register={register} label={firstName(peek)}
              onClose={() => onPeek(null)} onOpen={onOpen} onEdit={onEdit} onDelete={onDelete} onMarkLeft={onMarkLeft} onBringBack={onBringBack}
            />
          )}
        </div>
      )}
    </div>
  );
}
