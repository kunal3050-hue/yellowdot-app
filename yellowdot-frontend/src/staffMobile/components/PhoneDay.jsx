/**
 * PhoneDay.jsx — choosing a day on a phone: the week as a strip, a calendar
 * button in the title bar for any other date, and the day's heading.
 */
import { useRef } from "react";
import { CalendarDays } from "lucide-react";
import { MobileBarActions } from "./MobileBar";
import { BarButton } from "./PhoneUI";
import { formatDay, weekOf } from "./phoneFood";
import "./phoneFood.css";
import { useTranslation } from "react-i18next";

/**
 * marked(date), optional: whether the day gets a dot, or null while unknown.
 * markLabels: how a marked and an unmarked day are read out.
 * children: more title-bar buttons.
 */
export function DayPicker({ day, today, maxDay, onDay, marked, markLabels, children }) {
  const { t } = useTranslation("staff");
  const picker = useRef(null);

  function openCalendar() {
    try { picker.current.showPicker(); } catch { picker.current.focus(); }
  }

  return (
    <>
      <MobileBarActions>
        {children}
        <BarButton icon={CalendarDays} label={t("ui.chooseDate")} onClick={openCalendar} />
        <input
          ref={picker} type="date" className="fm-picker" tabIndex={-1} aria-hidden="true"
          value={day} max={maxDay} onChange={e => e.target.value && onDay(e.target.value)}
        />
      </MobileBarActions>

      <div className="fm-week" role="group" aria-label={t("ui.day")}>
        {weekOf(day).map(d => {
          const mark = marked ? marked(d) : null;
          return (
            <button
              key={d} className={d === today ? "fm-today" : undefined} disabled={d > maxDay}
              aria-pressed={d === day} onClick={() => onDay(d)}
              aria-label={`${formatDay(d, { weekday: "long", day: "numeric", month: "long" })}${mark === null ? "" : `, ${markLabels[mark ? 0 : 1]}`}`}
            >
              {formatDay(d, { weekday: "narrow" })}
              <b>{Number(d.slice(8))}</b>
              {marked && <i className={mark ? "fm-dot" : undefined} />}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** "Today, 17 Dec", a way back when today is in another week, and the page's own control. */
export function DayHead({ day, today, onDay, children }) {
  const { t } = useTranslation("staff");
  return (
    <div className="fm-head">
      <h2>{day === today ? t("ui.todayOn", { date: formatDay(day, { day: "numeric", month: "short" }) }) : formatDay(day, { weekday: "long", day: "numeric", month: "short" })}</h2>
      {!weekOf(day).includes(today) && <button className="fm-back" onClick={() => onDay(today)}>{t("ui.today")}</button>}
      {children}
    </div>
  );
}
