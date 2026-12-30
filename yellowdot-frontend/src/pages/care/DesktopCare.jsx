/**
 * DesktopCare.jsx — Care & Hygiene on a desktop or tablet: the children, and
 * the day's log beside them. Display only; pages/CareHygiene.jsx owns the data.
 */
import { useTranslation } from "react-i18next";
import { Check, Search, X } from "lucide-react";
import { Button, PageHeader } from "../../components/ui";
import ChildFace from "../../components/ui/ChildFace";
import { Chip } from "../../staffMobile/components/PhoneUI";
import { avatarGradient, initials } from "../gateRegister/helpers";
import { CareBar, CareForm, CareLog, LastCare, LogDate, UndoBar } from "./CareParts";
import "../gateRegister/desktopRegister.css";

export default function DesktopCare({
  loading, error, onRetry, canEdit, classes, cls, onClass, search, onSearch,
  view, onView, hereCount, noneCount, unmarked, shown, empty, picked, onPick, allPicked, onPickAll,
  away, showAway, onShowAway, bar, undoText, onUndo, log, today, onLogDate, editing, onEdit, changing, onChange,
}) {
  const { t } = useTranslation("staff");
  return (
    <div className="gd nt ch">
      <PageHeader
        title={t("hygiene.title")}
        actions={classes.length > 1 && (
          <div className="ch-chips" role="group" aria-label={t("ui.class")}>
            {["All", ...classes].map(c => <Chip key={c} label={c === "All" ? t("ui.allClasses") : c} active={cls === c} onClick={() => onClass(c)} />)}
          </div>
        )}
      />

      {error ? (
        <div className="gd-empty" role="alert">
          <p>{t("hygiene.loadFailed")}</p>
          <Button variant="outline" size="md" onClick={onRetry}>{t("common:actions.retry")}</Button>
        </div>
      ) : (
        <>
          <div className="ch-top">
            <div className="gd-search">
              <Search size={16} aria-hidden="true" />
              <input value={search} onChange={e => onSearch(e.target.value)} placeholder={t("naps.search")} aria-label={t("naps.search")} />
              {search && <button onClick={() => onSearch("")} aria-label={t("naps.clearSearch")}><X size={14} /></button>}
            </div>
            <Chip label={unmarked || showAway ? t("hygiene.allChildren") : t("hygiene.inSchool")} count={loading ? null : hereCount} active={view === "all"} onClick={() => onView("all")} />
            <Chip label={t("hygiene.nothingYet")} count={loading ? null : noneCount} active={view === "none"} onClick={() => onView("none")} />
          </div>

          <div className="nt-cols ch-cols" aria-busy={loading}>
            <section className="nt-card" aria-labelledby="ch-children">
              <div className="nt-head">
                <h2 id="ch-children">{t("hygiene.children")} <span>{loading ? "–" : shown.length}</span></h2>
                {shown.length > 0 && <button className="nt-link" onClick={onPickAll}>{allPicked ? t("naps.clear") : t("naps.selectAll")}</button>}
              </div>
              {unmarked && <p className="nt-soft">{t("naps.notMarked")}</p>}
              {loading ? <Ghosts /> : shown.length === 0 ? <p className="nt-none">{empty}</p> : (
                <ul className="nt-tiles ch-tiles">
                  {shown.map(s => (
                    <li key={s.id}>
                      <button className="nt-tile" aria-pressed={picked.has(s.id)} disabled={!!bar.saving} onClick={() => onPick(s.id)}>
                        <span className="nt-box" aria-hidden="true">{picked.has(s.id) && <Check size={14} strokeWidth={3} />}</span>
                        <span className="gd-ava" style={{ background: avatarGradient(s.name) }} aria-hidden="true"><ChildFace photo={s.photo}>{initials(s.name)}</ChildFace></span>
                        <span className="gd-info"><span className="gd-name">{s.name}</span><span className="gd-meta"><LastCare child={s} /></span></span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {away > 0 && (
                <p className="nt-soft ch-away">{t("naps.away", { count: away })} <button className="nt-link" onClick={onShowAway}>{showAway ? t("naps.hideAway") : t("naps.showAway")}</button></p>
              )}
              {picked.size > 0 && <div className="nt-stick"><CareBar {...bar} /></div>}
            </section>

            <section className="nt-card" aria-labelledby="ch-log">
              <div className="nt-head">
                <h2 id="ch-log">{t("hygiene.log")} <span>{loading || log.loading ? "–" : log.entries.length}</span></h2>
                <LogDate log={log} today={today} onLogDate={onLogDate} />
              </div>
              {loading ? <Ghosts /> : (
                <CareLog log={log} canEdit={canEdit} editing={editing} onEdit={onEdit}
                  form={entry => <CareForm key={entry.logId} entry={entry} changing={changing} onChange={onChange} onClose={() => onEdit(null)} />} />
              )}
            </section>
          </div>
        </>
      )}

      {undoText && <div className="nt-float"><UndoBar text={undoText} onUndo={onUndo} /></div>}
    </div>
  );
}

function Ghosts() {
  return <ul className="nt-rows" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <li key={i} className="nt-row gd-row--ghost"><span className="gd-ava" /><span className="gd-bar" /></li>)}</ul>;
}
