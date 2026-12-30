/**
 * DesktopNaps.jsx — Nap Tracker on a desktop or tablet: who is awake and who is
 * asleep, side by side. Display only; pages/NapTracker.jsx owns the data.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Search, X } from "lucide-react";
import { Button, Drawer, PageHeader } from "../../components/ui";
import ChildFace from "../../components/ui/ChildFace";
import { avatarGradient, initials } from "../gateRegister/helpers";
import { NapLength, NapLog, SinceText, StartBar, UndoBar, WakeForm } from "./NapParts";
import "../gateRegister/desktopRegister.css";

function Face({ name, photo }) {
  return <span className="gd-ava" style={{ background: avatarGradient(name) }} aria-hidden="true"><ChildFace photo={photo}>{initials(name)}</ChildFace></span>;
}

/** The form opens under its row, so the rest of the page stays in view. */
function WakePanel({ nap, onClose, ...form }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.scrollIntoView({ block: "nearest" });
    ref.current.querySelector("input").focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="nt-pop" role="dialog" aria-label={nap.name} ref={ref}>
      <h3>{nap.name}</h3>
      <WakeForm nap={nap} onCancel={onClose} {...form} />
    </div>
  );
}

export default function DesktopNaps({
  loading, error, onRetry, classes, cls, onClass, search, onSearch, canMark,
  awake, emptyAwake, sleeping, emptySleeping, picked, onPick, allPicked, onPickAll, away, showAway, onShowAway, unmarked,
  ago, onAgo, starting, onStart, undo, onUndo, waking, onWake, savingWake, onSaveWake, loadLog,
}) {
  const { t } = useTranslation("staff");
  const [logOpen, setLogOpen] = useState(false);

  return (
    <div className="gd nt">
      <PageHeader
        title={t("naps.title")}
        actions={<>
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
          </div>
          <Button variant="outline" size="md" onClick={() => setLogOpen(true)}>{t("naps.log")}</Button>
        </>}
      />

      {error ? (
        <div className="gd-empty" role="alert">
          <p>{t("naps.loadFailed")}</p>
          <Button variant="outline" size="md" onClick={onRetry}>{t("common:actions.retry")}</Button>
        </div>
      ) : (
        <div className="nt-cols" aria-busy={loading}>
          <section className="nt-card" aria-labelledby="nt-awake">
            <div className="nt-head">
              <h2 id="nt-awake">{t("naps.awake")} <span>{loading ? "–" : awake.length}</span></h2>
              {canMark && awake.length > 0 && <button className="nt-link" onClick={onPickAll}>{allPicked ? t("naps.clear") : t("naps.selectAll")}</button>}
            </div>
            {unmarked && <p className="nt-soft">{t("naps.notMarked")}</p>}
            {loading ? <Ghosts /> : awake.length === 0 ? <p className="nt-none">{emptyAwake}</p> : (
              <ul className="nt-tiles">
                {awake.map(s => (
                  <li key={s.id}>
                    <button className="nt-tile" aria-pressed={picked.has(s.id)} disabled={!canMark || starting} onClick={() => onPick(s.id)}>
                      <Face name={s.name} photo={s.photo} />
                      <span className="gd-info"><span className="gd-name">{s.name}</span><span className="gd-meta">{s.cls}</span></span>
                      {canMark && <span className="nt-box" aria-hidden="true">{picked.has(s.id) && <Check size={14} strokeWidth={3} />}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {canMark && awake.length > 0 && <div className="nt-stick"><StartBar count={picked.size} ago={ago} onAgo={onAgo} starting={starting} onStart={onStart} /></div>}
            {away > 0 && (
              <p className="nt-soft nt-away">{t("naps.away", { count: away })} <button className="nt-link" onClick={onShowAway}>{showAway ? t("naps.hideAway") : t("naps.showAway")}</button></p>
            )}
          </section>

          <section className="nt-card" aria-labelledby="nt-asleep">
            <div className="nt-head">
              <h2 id="nt-asleep">{t("naps.sleeping")} <span>{loading ? "–" : sleeping.length}</span></h2>
              {sleeping.length > 1 && <span className="nt-soft">{t("naps.longestFirst")}</span>}
            </div>
            {loading ? <Ghosts /> : sleeping.length === 0 ? <p className="nt-none">{emptySleeping}</p> : (
              <ul className="nt-rows">
                {sleeping.map(n => (
                  <li key={n.id} className={waking?.id === n.id ? "nt-row nt-row--open" : "nt-row"}>
                    <Face name={n.name} photo={n.photo} />
                    <div className="gd-info"><div className="gd-name">{n.name}</div><div className="gd-meta">{n.cls && `${n.cls} · `}<SinceText nap={n} /></div></div>
                    <NapLength nap={n} />
                    {canMark && (
                      <button className="gd-act" aria-expanded={waking?.id === n.id} disabled={savingWake} onClick={() => onWake(waking?.id === n.id ? null : n.id)}
                        aria-label={t("naps.wakeFor", { name: n.name })}>{n.unfinished ? t("naps.addTime") : t("naps.wake")}</button>
                    )}
                    {waking?.id === n.id && <WakePanel key={n.id} nap={n} saving={savingWake} onSave={onSaveWake} onClose={() => onWake(null)} />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {undo && <div className="nt-float"><UndoBar undo={undo} onUndo={onUndo} /></div>}

      <Drawer isOpen={logOpen} onClose={() => setLogOpen(false)} width={440} title={t("naps.log")}>
        {logOpen && <NapLog load={loadLog} cls={cls} />}
      </Drawer>
    </div>
  );
}

function Ghosts() {
  return <ul className="nt-rows" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <li key={i} className="nt-row gd-row--ghost"><span className="gd-ava" /><span className="gd-bar" /></li>)}</ul>;
}
