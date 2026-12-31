/**
 * PhoneStudents.jsx — the student directory as a phone screen, with the same
 * views and facts as the desktop list. Display only; pages/Students owns the
 * data and opens the profile.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Phone, TriangleAlert, UserPlus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, ClassSelect, Empty, GhostList, Problem, Sheet, useSearch } from "../components/PhoneUI";
import { telLink } from "../../utils/phoneLinks";
import { VIEWS, allergyOf, idOf, isActive, missingOf, parentsOf, todayOf, todayText } from "../../pages/Students/studentView";
import { ParentRow } from "../../pages/Students/StudentQuickView";

export default function PhoneStudents({ loading, failed, onRetry, rows, counts, classes, filters, onFilters, allergies, register, onOpen, onAdd }) {
  const { t } = useTranslation("staff");
  const { view, cls, search } = filters;
  const [calling, setCalling] = useState(null);
  const searchBox = useSearch(search, v => onFilters({ search: v }), t("students.search"));
  const waiting = loading && !rows.length;
  const broken = failed && !rows.length;

  return (
    <div className="pu">
      <MobileBarActions>
        {searchBox.button}
        {onAdd && <BarButton icon={UserPlus} label={t("students.add")} onClick={onAdd} />}
      </MobileBarActions>

      <div className="pu-tools">
        {searchBox.field}
        {classes.length > 1 && (
          <div className="st-tools-class"><ClassSelect classes={classes} value={cls} onChange={v => onFilters({ cls: v })} /></div>
        )}
        <div className="st-views" role="group" aria-label={t("students.title")}>
          {VIEWS.map(v => (
            <button key={v} aria-pressed={view === v} onClick={() => onFilters({ view: v })}>
              {t(`students.views.${v}`)} <b className={v === "missing" && counts[v] ? "st-warn" : undefined}>{waiting || broken ? "–" : counts[v]}</b>
            </button>
          ))}
        </div>
      </div>

      {waiting ? <GhostList /> : broken ? (
        <Problem text={t("students.loadFailed")} onRetry={onRetry} />
      ) : !rows.length ? (
        <Empty>{t(search || cls ? "students.noMatch" : `students.empty.${view}`)}</Empty>
      ) : (
        <ul className="pu-list">
          {rows.map(s => {
            const allergy = allergyOf(s, allergies);
            const today = isActive(s) ? todayOf(s, register) : null;
            const numbers = parentsOf(s).filter(p => p.phone);
            const callLabel = t("students.callParentsOf", { name: s.Student_Name });
            return (
              <li key={idOf(s)} className="pu-row">
                <button className="pu-open" onClick={() => onOpen(idOf(s))}>
                  <Avatar name={s.Student_Name || ""} photo={s.Profile_Image} />
                  <span className="pu-info">
                    <span className="pu-name">{s.Student_Name}</span>
                    <span className="st-line">
                      {s.Class}{s.Class && " · "}
                      {isActive(s) ? <span className={`st-today--${today?.state || "none"}`}>{todayText(today, t)}</span> : t(`studentForm.statuses.${s.Status}`)}
                    </span>
                    {allergy.state === "has" && <span className="st-line st-bad"><TriangleAlert size={14} aria-hidden="true" />{allergy.text}</span>}
                    {view === "missing" && <span className="st-line st-warn">{t("students.stillNeeded")} {missingOf(s, allergies).map(m => t(`students.missing.${m}`)).join(", ")}</span>}
                  </span>
                </button>
                {numbers.length === 1 && <a className="st-icon" href={telLink(numbers[0].phone)} aria-label={callLabel}><Phone size={18} /></a>}
                {numbers.length > 1 && <button className="st-icon" onClick={() => setCalling(s)} aria-label={callLabel}><Phone size={18} /></button>}
              </li>
            );
          })}
        </ul>
      )}

      {calling && (
        <Sheet title={t("students.callParentsOf", { name: calling.Student_Name })} onClose={() => setCalling(null)}>
          {parentsOf(calling).filter(p => p.phone).map(p => <ParentRow key={p.role} parent={p} />)}
        </Sheet>
      )}
    </div>
  );
}
