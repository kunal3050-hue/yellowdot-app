/**
 * PhoneMenus.jsx — Food Menu as a phone screen: a week to pick a day from, and
 * that day's six meals. Tapping one opens its dish. Display only;
 * pages/FoodMenu.jsx owns the data.
 */
import { useState } from "react";
import { Pencil, Plus, UtensilsCrossed } from "lucide-react";
import { useTranslation } from "react-i18next";
import { translateValue } from "../../i18n/values";
import DishForm from "../../pages/foodMenu/DishForm";
import { MEALS, dayBefore } from "../../pages/foodMenu/menuPlan";
import { DayHead, DayPicker } from "../components/PhoneDay";
import { GhostList, Problem, Sheet } from "../components/PhoneUI";
import { MEAL_ICONS, formatDay } from "../components/phoneFood";

export default function PhoneMenus({ loading, error, onRetry, plan, dishes, today, day, maxDay, onDay, can, copying, onSave, onCopy, onClear }) {
  const { t } = useTranslation("staff");
  const [editing, setEditing] = useState(null);   // a row of MEALS
  const meals = plan[day];
  const previous = !meals && can.create && dayBefore(plan, day);
  const label = d => formatDay(d, { weekday: "short", day: "numeric", month: "short" });
  const shown = MEALS.filter(m => meals?.[m.type] || can.create);

  return (
    <div className="pu">
      <DayPicker
        day={day} today={today} maxDay={maxDay} onDay={onDay}
        marked={d => (loading || error ? null : !!plan[d])} markLabels={[t("menus.marked"), t("menus.unmarked")]}
      />

      {loading ? <GhostList /> : error ? (
        <Problem text={t("menus.loadFailed")} onRetry={onRetry} />
      ) : (
        <>
          <DayHead day={day} today={today} onDay={onDay}>
            {meals && can.delete && <button className="pu-act pu-act--plain" onClick={() => onClear(day)}>{t("menus.clearDay")}</button>}
          </DayHead>

          {!meals && can.create && (
            <div className="fm-start">
              <p>{day === today ? t("menus.noneToday") : t("menus.noneDay")}</p>
              {previous && <button className="pu-act pu-act--out" disabled={copying} onClick={() => onCopy([{ from: previous, to: day }])}>{t("menus.copyFrom", { date: label(previous) })}</button>}
            </div>
          )}

          {shown.length > 0 ? (
            <ul className="fm-meals">
              {shown.map(m => {
                const Icon = MEAL_ICONS[m.type];
                const dish = meals?.[m.type];
                const body = <>
                  <span className="fm-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.75} /></span>
                  <span className="fm-dish">
                    <small>{translateValue("meal", m.type)}</small>
                    {dish ? <b>{dish.itemName}</b> : <i>{t("menus.addDish")}</i>}
                    {dish?.failed && <em>{t("menus.notSaved")}</em>}
                  </span>
                </>;
                return (
                  <li key={m.type}>
                    {(dish ? can.edit : can.create)
                      ? <button onClick={() => setEditing(m)}>{body}{dish ? <Pencil size={17} aria-hidden="true" /> : <Plus size={20} aria-hidden="true" />}</button>
                      : body}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="fm-none">
              <span className="fm-icon" aria-hidden="true"><UtensilsCrossed size={28} strokeWidth={1.75} /></span>
              <h3>{day === today ? t("menus.noneToday") : t("menus.noneDay")}</h3>
              {day <= today && <p>{t("menus.addFirst")}</p>}
            </div>
          )}
        </>
      )}

      {editing && (
        <Sheet title={`${translateValue("meal", editing.type)} · ${label(day)}`} onClose={() => setEditing(null)}>
          <DishForm
            sheet meal={editing} dayLabel={label(day)} value={meals?.[editing.type]} dishes={dishes[editing.type] || []}
            onSave={dish => { onSave(day, editing.type, dish); setEditing(null); }} onCancel={() => setEditing(null)}
          />
        </Sheet>
      )}
    </div>
  );
}
