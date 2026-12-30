/**
 * MealLog.jsx — the Consumption Log on screen: day and class, one tab per meal,
 * and a drop-down of amounts for each child. The phone has the same parts, with
 * "Log all" fixed above the dock. Display only; pages/FoodConsumption.jsx owns
 * the data and the saving.
 */
import { useRef } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Check, ChevronLeft, ChevronRight, TriangleAlert, UtensilsCrossed } from "lucide-react";
import { PageHeader } from "../../components/ui";
import { translateValue } from "../../i18n/values";
import { formatDay } from "../../staffMobile/components/phoneFood";
import { Avatar, ClassSelect, Empty, GhostList, Problem } from "../../staffMobile/components/PhoneUI";
import { addDays } from "../lessonPlans/lessonMeta";
import "../../staffMobile/components/phoneFood.css";
import "../naps/naps.css";
import "./meals.css";

const AMOUNTS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5];
const HALVES  = { 0.5: "½", 1.5: "1½", 2.5: "2½" };
const UNITS   = ["pcs", "bowl", "cup", "glass", "plate", "packet"];

/** "1½ bowls", "Didn't eat". A unit the app does not know is shown as typed. */
function useAmountText() {
  const { t } = useTranslation("staff");
  const unitText = (unit, count) => UNITS.includes(unit) ? t(`meals.units.${unit}`, { count }) : unit || "";
  const amountText = (quantity, unit) => quantity > 0
    ? `${HALVES[quantity] || quantity} ${unitText(unit, quantity > 1 ? 2 : 1)}`.trim() : t("meals.didntEat");
  return { unitText, amountText };
}

function DayStepper({ date, today, onDate }) {
  const { t } = useTranslation("staff");
  const picker = useRef(null);
  function openCalendar() {
    try { picker.current.showPicker(); } catch { picker.current.focus(); }
  }
  return (
    <div className="ml-day" role="group" aria-label={t("ui.day")}>
      <button onClick={() => onDate(addDays(date, -1))} aria-label={t("meals.dayBefore")}><ChevronLeft size={18} /></button>
      <button className="ml-date" onClick={openCalendar} title={t("ui.chooseDate")}>
        {date === today ? t("ui.todayOn", { date: formatDay(date, { day: "numeric", month: "short" }) }) : formatDay(date, { weekday: "short", day: "numeric", month: "short" })}
      </button>
      <button onClick={() => onDate(addDays(date, 1))} disabled={date >= today} aria-label={t("meals.dayAfter")}><ChevronRight size={18} /></button>
      <input ref={picker} type="date" className="fm-picker" tabIndex={-1} aria-hidden="true" value={date} max={today}
        onChange={e => e.target.value && e.target.value <= today && onDate(e.target.value)} />
    </div>
  );
}

function AmountSelect({ row, unit, disabled, onChoose }) {
  const { t } = useTranslation("staff");
  const { amountText } = useAmountText();
  const { quantity } = row;
  // An amount from before may not be one of the choices.
  const amounts = quantity > 0 && !AMOUNTS.includes(quantity) ? [...AMOUNTS, quantity].sort((a, b) => a - b) : AMOUNTS;
  return (
    <select
      className={`ml-amount${quantity === null ? "" : quantity > 0 ? " ml-amount--ate" : " ml-amount--nil"}`}
      value={quantity === null ? "" : String(quantity)} disabled={disabled} aria-label={t("meals.howMuch", { name: row.name })}
      onChange={e => onChoose(row.id, e.target.value === "clear" ? null : Number(e.target.value))}
    >
      {quantity === null && <option value="" disabled>{t("meals.choose")}</option>}
      <option value="0">{t("meals.didntEat")}</option>
      {amounts.map(q => <option key={q} value={q}>{amountText(q, unit)}</option>)}
      {quantity !== null && <option value="clear">{t("meals.clear")}</option>}
    </select>
  );
}

function Child({ row, slot, onChoose }) {
  const { t } = useTranslation("staff");
  return (
    <li className="ml-row">
      <Avatar name={row.name} photo={row.photo} />
      <div className="ml-info">
        <span className="ml-name">{row.name}</span>
        {/* Never cut short: the end of the list may be the food being served. */}
        {row.allergy && <span className="ml-allergy"><TriangleAlert size={14} strokeWidth={2.5} aria-hidden="true" /><span>{t("meals.allergy", { list: row.allergy })}</span></span>}
        {row.failed && <span className="ml-failed" role="alert">{t("meals.notSaved")} <button onClick={() => onChoose(row.id, row.quantity)}>{t("common:actions.retry")}</button></span>}
      </div>
      <AmountSelect row={row} unit={slot.unitType} disabled={!slot.itemName} onChoose={onChoose} />
    </li>
  );
}

function LogAll({ count, unit, bulk, onBulk, busy, onLogAll }) {
  const { t } = useTranslation("staff");
  const { amountText } = useAmountText();
  return (
    <div className="nt-start ml-all">
      <select value={bulk} onChange={e => onBulk(Number(e.target.value))} disabled={busy} aria-label={t("meals.allAmount")}>
        {AMOUNTS.map(q => <option key={q} value={q}>{amountText(q, unit)}</option>)}
      </select>
      <button className="nt-btn nt-btn--main" onClick={onLogAll} disabled={busy}>{busy ? t("form.saving") : t("meals.logAll", { count })}</button>
    </div>
  );
}

function UndoBar({ undo, onUndo }) {
  const { t } = useTranslation("staff");
  const { amountText } = useAmountText();
  const amount = undo.quantity === null ? t("meals.cleared") : amountText(undo.quantity, undo.unit);
  return (
    <div className="nt-undo" role="status">
      <span>{undo.count === 1 ? t("meals.loggedOne", { name: undo.name, amount }) : t("meals.loggedMany", { count: undo.count, amount })}</span>
      <button onClick={onUndo}>{t("meals.undo")}</button>
    </div>
  );
}

function NoMenu({ date, today, canCreateMenu }) {
  const { t } = useTranslation("staff");
  const isToday = date === today;
  return (
    <div className="fm-none">
      <span className="fm-icon" aria-hidden="true"><UtensilsCrossed size={28} strokeWidth={1.75} /></span>
      <h3>{isToday ? t("menus.noneToday") : t("menus.noneDay")}</h3>
      <p>{canCreateMenu ? t("menus.addFirst") : t("meals.askAdmin")}</p>
      {canCreateMenu && <Link className="pu-act pu-act--out" to="/food-menu" state={{ day: date }}>{isToday ? t("menus.addToday") : t("menus.add")}</Link>}
    </div>
  );
}

export default function MealLog({
  phone, loading, failed, onRetry, canCreateMenu, date, today, onDate, classes, cls, onClass,
  tabs, total, slot, onMeal, rows, onChoose, allergiesFailed, onRetryAllergies,
  unmarked, away, showAway, onShowAway, left, bulk, onBulk, loggingAll, onLogAll, undo, onUndo,
}) {
  const { t } = useTranslation("staff");
  const { unitText } = useAmountText();
  const tools = <><DayStepper date={date} today={today} onDate={onDate} /><ClassSelect classes={classes} value={cls} onChange={onClass} all={null} /></>;
  // Not the same as "none left": an amount that did not save still needs a retry.
  const allDone = total > 0 && tabs.find(m => m.type === slot?.mealType)?.done === total;
  const undoBar = undo && <UndoBar undo={undo} onUndo={onUndo} />;
  const logAll  = left > 0 && <LogAll count={left} unit={slot.unitType} bulk={bulk} onBulk={onBulk} busy={loggingAll} onLogAll={onLogAll} />;

  return (
    <div className={phone ? "pu ml ml--phone" : "ml"}>
      {phone ? <div className="ml-tools">{tools}</div> : <PageHeader title={t("modules.food_consumption")} actions={tools} />}

      {loading ? <GhostList /> : failed ? <Problem text={t("meals.loadFailed")} onRetry={onRetry} />
        : !slot ? <NoMenu date={date} today={today} canCreateMenu={canCreateMenu} /> : (
        <>
          <div className="ml-tabs" role="group" aria-label={t("meals.meal")}>
            {tabs.map(m => (
              <button key={m.type} aria-pressed={m.type === slot.mealType} onClick={() => onMeal(m.type)}>
                {translateValue("meal", m.type)}{" "}
                {total > 0 && m.done === total
                  ? <span className="ml-done">{t("meals.all")} <Check size={14} strokeWidth={3} aria-hidden="true" /></span>
                  : <span>{m.done}/{total}</span>}
              </button>
            ))}
          </div>

          <div className="ml-dish">
            <h2>{slot.itemName || t("meals.noDish")}</h2>
            {slot.itemName && slot.unitType && <span className="nt-soft">{t("meals.countedIn", { unit: unitText(slot.unitType, 2) })}</span>}
            {(left > 0 || allDone) && <b className="ml-left">{left ? t("meals.left", { count: left }) : t("meals.allLogged")}</b>}
            {!phone && logAll}
          </div>

          {allergiesFailed && (
            <div className="ml-warn" role="alert">
              <TriangleAlert size={16} strokeWidth={2.5} aria-hidden="true" />
              <span>{t("meals.allergiesFailed")}</span>
              <button onClick={onRetryAllergies}>{t("common:actions.retry")}</button>
            </div>
          )}
          {unmarked && <p className="nt-soft ml-note">{t("meals.notMarked")}</p>}

          {rows.length === 0 ? <Empty>{t("meals.noStudents")}</Empty> : (
            <ul className="ml-list" style={{ "--rows": Math.ceil(rows.length / 2) }}>
              {rows.map(r => <Child key={r.id} row={r} slot={slot} onChoose={onChoose} />)}
            </ul>
          )}
          {(away > 0 || showAway) && (
            <p className="nt-soft ml-note">
              {away > 0 && t(date === today ? "meals.away" : "meals.awayThen", { count: away })}{" "}
              <button className="nt-link" onClick={onShowAway}>{showAway ? t("naps.hideAway") : t("naps.showAway")}</button>
            </p>
          )}
        </>
      )}

      {phone ? (undo || logAll) && <div className="nt-foot">{undoBar}{logAll}</div> : undo && <div className="nt-float">{undoBar}</div>}
    </div>
  );
}
