/**
 * PhoneCare.jsx — Care & Hygiene as a phone screen: tick the children, tap what
 * happened. Display only; pages/CareHygiene.jsx owns the data and actions.
 */
import { useState } from "react";
import { Check, ScrollText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, ClassSelect, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../components/PhoneUI";
import { CareBar, CareForm, CareLog, LastCare, LogDate, UndoBar } from "../../pages/care/CareParts";

export default function PhoneCare({
  loading, error, onRetry, canEdit, classes, cls, onClass, search, onSearch,
  view, onView, hereCount, noneCount, unmarked, shown, empty, picked, onPick, allPicked, onPickAll,
  away, showAway, onShowAway, bar, undoText, onUndo, log, today, onLogDate, editing, onEdit, changing, onChange,
}) {
  const { t } = useTranslation("staff");
  const searchBox = useSearch(search, onSearch, t("naps.search"));
  const [logOpen, setLogOpen] = useState(false);
  const picking = picked.size > 0;
  const counted = !loading && !error;

  return (
    <div className={`pu nt-phone ch-phone${picking ? " ch-phone--bar" : ""}`}>
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={ScrollText} label={t("hygiene.log")} onClick={() => setLogOpen(true)} />
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <Chip label={unmarked || showAway ? t("hygiene.allChildren") : t("hygiene.inSchool")} count={counted ? hereCount : null} active={view === "all"} onClick={() => onView("all")} />
        <Chip label={t("hygiene.nothingYet")} count={counted ? noneCount : null} active={view === "none"} onClick={() => onView("none")} />
        <ClassSelect classes={classes} value={cls} onChange={onClass} all="All" />
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={t("hygiene.loadFailed")} onRetry={onRetry} /> : (
        <>
          {(unmarked || away > 0 || shown.length > 0) && (
            <div className="nt-lead">
              <span className="nt-soft">
                {unmarked ? t("naps.notMarked") : away > 0 && <>{t("naps.away", { count: away })} <button className="nt-link" onClick={onShowAway}>{showAway ? t("naps.hideAway") : t("naps.showAway")}</button></>}
              </span>
              {shown.length > 0 && <button className="nt-link" onClick={onPickAll}>{allPicked ? t("naps.clear") : t("naps.selectAll")}</button>}
            </div>
          )}
          {shown.length === 0 ? <Empty>{empty}</Empty> : (
            <ul className="pu-list">
              {shown.map(s => (
                <li key={s.id}>
                  <button className="pu-row nt-pick" aria-pressed={picked.has(s.id)} disabled={!!bar.saving} onClick={() => onPick(s.id)}>
                    <span className="nt-box" aria-hidden="true">{picked.has(s.id) && <Check size={15} strokeWidth={3} />}</span>
                    <Avatar name={s.name} photo={s.photo} />
                    <span className="pu-info"><span className="pu-name">{s.name}</span><span className="pu-meta"><LastCare child={s} /></span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {picking ? <div className="ch-dock"><CareBar {...bar} /></div>
        : undoText && <div className="nt-foot"><UndoBar text={undoText} onUndo={onUndo} /></div>}

      {editing ? (
        <Sheet title={editing.studentName} onClose={() => onEdit(null)}>
          {editing.loggedByName && <p className="nt-soft ch-pad ch-sheet-by">{t("hygiene.by", { name: editing.loggedByName })}</p>}
          <CareForm key={editing.logId} entry={editing} changing={changing} onChange={onChange} onClose={() => onEdit(null)} />
        </Sheet>
      ) : logOpen && (
        <Sheet title={t("hygiene.log")} onClose={() => { setLogOpen(false); onLogDate(today); }}>
          <div className="ch-sheet">
            <LogDate log={log} today={today} onLogDate={onLogDate} />
            <CareLog log={log} canEdit={canEdit} editing={editing} onEdit={onEdit} />
          </div>
        </Sheet>
      )}
    </div>
  );
}
