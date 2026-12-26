/**
 * PhoneMeals.jsx — Consumption Log as a phone screen: pick the day and the
 * meal, then one tap per child. One child's amounts are open at a time, and
 * choosing one moves on to the next child not logged yet. Display only;
 * pages/FoodConsumption.jsx owns the data and the autosave.
 */
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, History, TriangleAlert, UtensilsCrossed } from "lucide-react";
import { Avatar, BarButton, ClassSelect, Empty, GhostList, Problem, Sheet } from "../components/PhoneUI";
import { DayHead, DayPicker } from "../components/PhoneDay";
import { MEAL_ICONS } from "../components/phoneFood";
import { Trans, useTranslation } from "react-i18next";
import { translateValue } from "../../i18n/values";

/** The amounts for one child; scrolls itself clear of the dock when it opens. */
function Amounts({ row, quantities, onPick, onClear }) {
  const { t } = useTranslation("staff");
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, []);
  return (
    <div className="fc-amounts" role="group" aria-label={t("meals.howMuch", { name: row.name })} ref={ref}>
      {quantities.filter(q => q > 0).map(q => (
        <button key={q} aria-pressed={row.status !== "" && Number(row.quantity) === q} onClick={() => onPick(q)}>{q}</button>
      ))}
      <button className="fc-nil" aria-pressed={row.status !== "" && Number(row.quantity) === 0} onClick={() => onPick(0)}>{t("meals.didntEat")}</button>
      {row.status && <button className="fc-clear" onClick={onClear}>{t("meals.clear")}</button>}
    </div>
  );
}

function MealLog({ rows, mealInfo, quantities, onQuantity, onClear }) {
  const { t } = useTranslation("staff");
  const isLogged = r => !!r.status && !r.failed;
  const next = (from) => rows.slice(from).find(r => !isLogged(r))?.id ?? null;
  const [openId, setOpenId] = useState(() => next(0));
  const logged = rows.filter(isLogged).length;

  function pick(row, quantity) {
    onQuantity(row.id, quantity);
    // Correcting a child already logged should not jump anywhere.
    setOpenId(isLogged(row) ? null : next(rows.indexOf(row) + 1));
  }

  return (
    <>
      <div className="fc-dish">
        <p>
          <b>{mealInfo?.itemName || t("meals.noDish")}</b>
          {mealInfo?.unitType && <small>{t("meals.countedIn", { unit: mealInfo.unitType })}</small>}
        </p>
        <p><Trans t={t} i18nKey="meals.logged" values={{ done: logged, total: rows.length }} components={{ b: <b /> }} /></p>
        <progress value={logged} max={rows.length} aria-label={t("meals.childrenLogged")} />
      </div>
      <ul className="pu-list">
        {rows.map(r => {
          const open = r.id === openId && !!mealInfo?.itemName;
          const note = r.saving ? t("meals.saving") : r.failed ? t("meals.notSaved") : r.saved ? (r.status ? t("meals.saved") : t("meals.cleared")) : "";
          return (
            <li key={r.id} className={`fc-row${open ? " fc-row--open" : ""}`}>
              <button className="pu-open" aria-expanded={open} disabled={!mealInfo?.itemName} onClick={() => setOpenId(open ? null : r.id)}>
                <Avatar name={r.name} photo={r.photo} />
                <span className="pu-info">
                  <span className="pu-name">{r.name}</span>
                  {r.allergy && <span className="fc-allergy"><TriangleAlert size={14} strokeWidth={2.5} aria-hidden="true" /><span>{t("meals.allergy", { list: r.allergy })}</span></span>}
                  <span className={`pu-meta${r.failed && !r.saving ? " fc-failed" : ""}`} aria-live="polite">{note}</span>
                </span>
                {!r.status ? !open && <span className="fc-value fc-value--add">{t("meals.add")}</span>
                  : r.status === "Ate" ? <span className="fc-value">{r.quantity} {mealInfo?.unitType}</span>
                  : <span className="fc-value fc-value--nil">{t("meals.didntEat")}</span>}
              </button>
              {open && <Amounts row={r} quantities={quantities} onPick={q => pick(r, q)} onClear={() => { onClear(r.id); setOpenId(null); }} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default function PhoneMeals({
  loading, error, onRetry, canCreateMenu, refreshing,
  date, today, onDate, classes, cls, onClass,
  meals, meal, mealInfo, onMeal, quantities, rows, onQuantity, onClear, summary, allergiesFailed, onRetryAllergies,
}) {
  const { t } = useTranslation("staff");
  const [showSummary, setShowSummary] = useState(false);
  const isToday = date === today;

  return (
    <div className="pu">
      <DayPicker day={date} today={today} maxDay={today} onDay={onDate}>
        <BarButton icon={History} label={t("meals.latest")} onClick={() => setShowSummary(true)} />
      </DayPicker>
      <DayHead day={date} today={today} onDay={onDate}>
        <ClassSelect classes={classes} value={cls} onChange={onClass} all={null} />
      </DayHead>

      {loading ? <GhostList /> : error ? (
        <Problem text={t("meals.loadFailed")} onRetry={onRetry} />
      ) : meals.length === 0 ? (
        <div className="fm-none">
          <span className="fm-icon" aria-hidden="true"><UtensilsCrossed size={28} strokeWidth={1.75} /></span>
          <h3>{isToday ? t("menus.noneToday") : t("menus.noneDay")}</h3>
          <p>{canCreateMenu ? t("menus.addFirst") : t("meals.askAdmin")}</p>
          {canCreateMenu && <Link className="pu-act pu-act--out" to="/food-menu" state={{ day: date }}>{isToday ? t("menus.addToday") : t("menus.add")}</Link>}
        </div>
      ) : (
        <>
          <div className="fc-meals" role="group" aria-label={t("meals.meal")}>
            {meals.map(m => {
              const Icon = MEAL_ICONS[m.type] || UtensilsCrossed;
              return (
                <button key={m.type} aria-pressed={m.type === meal} onClick={() => onMeal(m.type)}>
                  <Icon size={22} strokeWidth={1.75} aria-hidden="true" />
                  <span>{translateValue("meal", m.type)}</span>
                  {m.done && <i><Check size={11} strokeWidth={3.5} role="img" aria-label={t("meals.allLogged")} /></i>}
                </button>
              );
            })}
          </div>
          {allergiesFailed && <Problem text={t("meals.allergiesFailed")} onRetry={onRetryAllergies} />}
          {refreshing ? <GhostList /> : rows.length === 0 ? <Empty>{t("meals.noStudents")}</Empty> : (
            <MealLog key={`${date} ${cls} ${meal}`} rows={rows} mealInfo={mealInfo} quantities={quantities} onQuantity={onQuantity} onClear={onClear} />
          )}
        </>
      )}

      {showSummary && (
        <Sheet title={t("meals.latest")} onClose={() => setShowSummary(false)}>
          {summary.length === 0 ? <p className="pu-none">{t("meals.nothingYet")}</p> : (
            <ul className="pu-feed">
              {summary.map(e => (
                <li key={e.key}>
                  <span><b>{e.studentName}</b> {translateValue("meal", e.mealType)}</span>
                  <span>{e.status === "Ate" ? `${e.quantity} ${e.unit}` : t("meals.didntEat")}</span>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </div>
  );
}
