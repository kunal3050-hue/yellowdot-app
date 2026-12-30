/**
 * PhoneNaps.jsx — Nap Tracker as a phone screen: tick who has fallen asleep,
 * start them together, wake them one by one. Display only; pages/NapTracker.jsx
 * owns the data and actions.
 */
import { useState } from "react";
import { Check, MoreVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, ClassSelect, Empty, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../components/PhoneUI";
import { NapLength, NapLog, SinceText, StartBar, UndoBar, WakeForm } from "../../pages/naps/NapParts";

export default function PhoneNaps({
  loading, error, onRetry, classes, cls, onClass, search, onSearch, canMark,
  awake, emptyAwake, sleeping, emptySleeping, picked, onPick, allPicked, onPickAll, away, showAway, onShowAway, unmarked,
  ago, onAgo, starting, onStart, undo, onUndo, waking, onWake, savingWake, onSaveWake, loadLog,
}) {
  const { t } = useTranslation("staff");
  const searchBox = useSearch(search, onSearch, t("naps.search"));
  const [view, setView] = useState("awake");
  const [logOpen, setLogOpen] = useState(false);
  const isAwake = view === "awake";
  const picking = canMark && isAwake && picked.size > 0;

  return (
    <div className="pu nt-phone">
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={MoreVertical} label={t("naps.log")} onClick={() => setLogOpen(true)} />
      </MobileBarActions>

      <PhoneTools search={searchBox.field}>
        <Chip label={t("naps.awake")} count={loading || error ? null : awake.length} active={isAwake} onClick={() => setView("awake")} />
        <Chip label={t("naps.sleeping")} count={loading || error ? null : sleeping.length} active={!isAwake} onClick={() => setView("asleep")} />
        <ClassSelect classes={classes} value={cls} onChange={onClass} all="All" />
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={t("naps.loadFailed")} onRetry={onRetry} /> : isAwake ? (
        <>
          {(unmarked || away > 0 || (canMark && awake.length > 0)) && (
            <div className="nt-lead">
              <span className="nt-soft">
                {unmarked ? t("naps.notMarked") : away > 0 && <>{t("naps.away", { count: away })} <button className="nt-link" onClick={onShowAway}>{showAway ? t("naps.hideAway") : t("naps.showAway")}</button></>}
              </span>
              {canMark && awake.length > 0 && <button className="nt-link" onClick={onPickAll}>{allPicked ? t("naps.clear") : t("naps.selectAll")}</button>}
            </div>
          )}
          {awake.length === 0 ? <Empty>{emptyAwake}</Empty> : (
            <ul className="pu-list">
              {awake.map(s => (
                <li key={s.id}>
                  <button className="pu-row nt-pick" aria-pressed={picked.has(s.id)} disabled={!canMark || starting} onClick={() => onPick(s.id)}>
                    <Avatar name={s.name} photo={s.photo} />
                    <span className="pu-info"><span className="pu-name">{s.name}</span><span className="pu-meta">{s.cls}</span></span>
                    {canMark && <span className="nt-box" aria-hidden="true">{picked.has(s.id) && <Check size={15} strokeWidth={3} />}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : sleeping.length === 0 ? <Empty>{emptySleeping}</Empty> : (
        <ul className="pu-list">
          {sleeping.map(n => (
            <li key={n.id} className="pu-row">
              <Avatar name={n.name} photo={n.photo} />
              <div className="pu-info"><div className="pu-name">{n.name}</div><div className="pu-meta"><SinceText nap={n} /></div></div>
              <NapLength nap={n} />
              {canMark && <button className="pu-act pu-act--plain pu-act--end" onClick={() => onWake(n.id)} aria-label={t("naps.wakeFor", { name: n.name })}>{n.unfinished ? t("naps.addTime") : t("naps.wake")}</button>}
            </li>
          ))}
        </ul>
      )}

      {(undo || picking) && (
        <div className="nt-foot">
          {undo && <UndoBar undo={undo} onUndo={onUndo} />}
          {picking && <StartBar count={picked.size} ago={ago} onAgo={onAgo} starting={starting} onStart={onStart} />}
        </div>
      )}

      {waking && (
        <Sheet title={waking.name} onClose={() => onWake(null)}>
          <WakeForm key={waking.id} nap={waking} saving={savingWake} onSave={onSaveWake} onCancel={() => onWake(null)} />
        </Sheet>
      )}
      {logOpen && <Sheet title={t("naps.log")} onClose={() => setLogOpen(false)}><NapLog load={loadLog} cls={cls} /></Sheet>}
    </div>
  );
}
