/**
 * PhoneMenus.jsx — Food Menu as a phone screen: a week to pick a day from, and
 * that day's dishes. A day without a menu says so. Display only;
 * pages/FoodMenu.jsx owns the data, the chosen day and the entry form.
 */
import { useRef } from "react";
import { CalendarDays, Cookie, CookingPot, EggFried, Milk, Soup, UtensilsCrossed, Wheat } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { BarButton, GhostList, Problem } from "../components/PhoneUI";
import "./phoneMenus.css";

const ICONS = {
  "Breakfast": EggFried, "Mid-Morning": Soup, "Roti Sabzi": Wheat,
  "Dal Rice": CookingPot, "Milk": Milk, "Snacks": Cookie,
};

const asDate = iso => new Date(`${iso}T00:00:00Z`);
const format = (iso, options) => asDate(iso).toLocaleDateString("en-IN", { ...options, timeZone: "UTC" });

function addDays(iso, n) {
  const d = asDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Monday to Sunday of the week `iso` falls in. */
function weekOf(iso) {
  const monday = addDays(iso, -((asDate(iso).getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

/**
 * days: { [date]: [{ type, item }] }, only days that have a menu.
 * onAdd(date, copyFrom?), onEdit(date) and onDelete(date) are null when not allowed.
 */
export default function PhoneMenus({ loading, error, onRetry, days, today, day, maxDay, onDay, onAdd, onEdit, onDelete }) {
  const picker = useRef(null);
  const meals = days[day];
  const previous = Object.keys(days).filter(d => d < day).sort().pop();
  const isToday = day === today;
  const week = weekOf(day);

  function openCalendar() {
    try { picker.current.showPicker(); } catch { picker.current.focus(); }
  }

  return (
    <div className="pu">
      <MobileBarActions>
        <BarButton icon={CalendarDays} label="Choose a date" onClick={openCalendar} />
        <input
          ref={picker} type="date" className="fm-picker" tabIndex={-1} aria-hidden="true"
          value={day} max={maxDay} onChange={e => e.target.value && onDay(e.target.value)}
        />
      </MobileBarActions>

      <div className="fm-week" role="group" aria-label="Day">
        {week.map(d => (
          <button
            key={d} className={d === today ? "fm-today" : undefined} aria-pressed={d === day} onClick={() => onDay(d)}
            aria-label={`${format(d, { weekday: "long", day: "numeric", month: "long" })}${loading || error ? "" : days[d] ? ", menu added" : ", no menu"}`}
          >
            {format(d, { weekday: "narrow" })}
            <b>{Number(d.slice(8))}</b>
            <i className={days[d] ? "fm-dot" : undefined} />
          </button>
        ))}
      </div>

      {loading ? <GhostList /> : error ? (
        <Problem text="Could not load the menus. Check your connection." onRetry={onRetry} />
      ) : (
        <>
          <div className="fm-head">
            <h2>{isToday ? `Today, ${format(day, { day: "numeric", month: "short" })}` : format(day, { weekday: "long", day: "numeric", month: "short" })}</h2>
            {!week.includes(today) && <button className="fm-back" onClick={() => onDay(today)}>Today</button>}
            {meals && (onEdit
              ? <button className="pu-act pu-act--plain" onClick={() => onEdit(day)}>Edit</button>
              : onDelete && <button className="pu-act pu-act--plain" onClick={() => onDelete(day)}>Delete</button>)}
          </div>

          {meals ? (
            <ul className="fm-meals">
              {meals.map(m => {
                const Icon = ICONS[m.type] || UtensilsCrossed;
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
                  Copy from {format(previous, { weekday: "short", day: "numeric", month: "short" })}
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
