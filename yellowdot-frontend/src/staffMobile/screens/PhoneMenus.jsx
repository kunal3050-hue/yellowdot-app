/**
 * PhoneMenus.jsx — Food Menu as a phone screen: a week to pick a day from, and
 * that day's dishes. A day without a menu says so. Display only;
 * pages/FoodMenu.jsx owns the data, the chosen day and the entry form.
 */
import { UtensilsCrossed } from "lucide-react";
import { GhostList, Problem } from "../components/PhoneUI";
import { DayHead, DayPicker } from "../components/PhoneDay";
import { MEAL_ICONS, formatDay } from "../components/phoneFood";

/**
 * days: { [date]: [{ type, item }] }, only days that have a menu.
 * onAdd(date, copyFrom?), onEdit(date) and onDelete(date) are null when not allowed.
 */
export default function PhoneMenus({ loading, error, onRetry, days, today, day, maxDay, onDay, onAdd, onEdit, onDelete }) {
  const meals = days[day];
  const previous = Object.keys(days).filter(d => d < day).sort().pop();
  const isToday = day === today;

  return (
    <div className="pu">
      <DayPicker
        day={day} today={today} maxDay={maxDay} onDay={onDay}
        marked={d => (loading || error ? null : !!days[d])} markLabels={["menu added", "no menu"]}
      />

      {loading ? <GhostList /> : error ? (
        <Problem text="Could not load the menus. Check your connection." onRetry={onRetry} />
      ) : (
        <>
          <DayHead day={day} today={today} onDay={onDay}>
            {meals && (onEdit
              ? <button className="pu-act pu-act--plain" onClick={() => onEdit(day)}>Edit</button>
              : onDelete && <button className="pu-act pu-act--plain" onClick={() => onDelete(day)}>Delete</button>)}
          </DayHead>

          {meals ? (
            <ul className="fm-meals">
              {meals.map(m => {
                const Icon = MEAL_ICONS[m.type] || UtensilsCrossed;
                return (
                  <li key={m.type}>
                    <span className="fm-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.75} /></span>
                    <span><b>{m.item}</b><small>{m.type}</small></span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="fm-none">
              <span className="fm-icon" aria-hidden="true"><UtensilsCrossed size={28} strokeWidth={1.75} /></span>
              <h3>No menu for {isToday ? "today" : "this day"}</h3>
              {day <= today && <p>Meals can't be recorded until it's added.</p>}
              {onAdd && <button className="pu-act pu-act--out" onClick={() => onAdd(day)}>Add {isToday ? "today's" : "a"} menu</button>}
              {onAdd && previous && (
                <button className="pu-act pu-act--plain" onClick={() => onAdd(day, previous)}>
                  Copy from {formatDay(previous, { weekday: "short", day: "numeric", month: "short" })}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
