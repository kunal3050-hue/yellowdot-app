/**
 * DesktopMenus.jsx — Food Menu on a desktop or tablet: a week, meals down the
 * side and days across the top, typed straight into. Display only;
 * pages/FoodMenu.jsx owns the data.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Copy, Plus, Printer, Trash2 } from "lucide-react";
import { Button, PageHeader } from "../../components/ui";
import { translateValue } from "../../i18n/values";
import { MEAL_ICONS, formatDay, weekOf } from "../../staffMobile/components/phoneFood";
import DishForm from "./DishForm";
import PrintWeek from "./PrintWeek";
import { MEALS, addDays, dayBefore, isSunday, weekToCopy } from "./menuPlan";
import "../gateRegister/desktopRegister.css";

const short = iso => formatDay(iso, { weekday: "short", day: "numeric", month: "short" });
const cellId = (date, i) => `fw-${date}-${i}`;

export default function DesktopMenus({
  loading, error, onRetry, plan, dishes, today, day, maxDay, onDay, can, copying, onSave, onCopy, onClear,
}) {
  const { t } = useTranslation("staff");
  const [editing, setEditing] = useState(null);   // { date, i }
  const [printing, setPrinting] = useState(false);
  const refocus = useRef(null);
  useEffect(() => {
    if (!editing && refocus.current) document.getElementById(refocus.current)?.focus();
    refocus.current = null;
  }, [editing]);

  const full = weekOf(day);
  // Sunday only takes up room when it has something to show.
  const week = full.filter(d => !isSunday(d) || plan[d] || d === today);
  const thisWeek = full.includes(today);
  const from = can.create && !loading ? weekToCopy(plan, full, today) : null;
  const hasMenu = week.some(d => plan[d]);
  const mayEdit = (date, i) => (plan[date]?.[MEALS[i].type] ? can.edit : can.create);

  function goTo(d) { setEditing(null); onDay(d); }

  function save(date, i, dish, byKey) {
    onSave(date, MEALS[i].type, dish);
    if (!byKey) { setEditing(e => (e?.date === date && e.i === i ? null : e)); return; }
    // Enter carries on down the day, to the next meal still to be filled.
    const next = MEALS.findIndex((m, n) => n > i && !plan[date]?.[m.type]);
    if (dish.itemName && next > 0 && can.create) setEditing({ date, i: next });
    else { refocus.current = cellId(date, i); setEditing(null); }
  }

  return (
    <div className="gd fw">
      <PageHeader
        title={t("menus.title")}
        actions={!error && <>
          {from && (
            <Button variant="outline" size="md" leftIcon={<Copy size={16} />} loading={copying} onClick={() => onCopy(from.days)}>
              {thisWeek && from.monday === addDays(full[0], -7)
                ? t("menus.copyLastWeek")
                : t("menus.copyWeekOf", { date: formatDay(from.monday, { day: "numeric", month: "short" }) })}
            </Button>
          )}
          {hasMenu && <Button variant="outline" size="md" leftIcon={<Printer size={16} />} onClick={() => setPrinting(true)}>{t("menus.print")}</Button>}
        </>}
      />

      {error ? (
        <div className="gd-empty" role="alert">
          <p>{t("menus.loadFailed")}</p>
          <Button variant="outline" size="md" onClick={onRetry}>{t("common:actions.retry")}</Button>
        </div>
      ) : (
        <>
          <div className="fw-bar">
            <button className="fw-step" onClick={() => goTo(addDays(day, -7))} aria-label={t("menus.previousWeek")}><ChevronLeft size={18} /></button>
            <button className="fw-step" disabled={addDays(full[0], 7) > maxDay} onClick={() => goTo([addDays(day, 7), maxDay].sort()[0])} aria-label={t("menus.nextWeek")}><ChevronRight size={18} /></button>
            <h2 aria-live="polite">{formatDay(full[0], { day: "numeric", month: "short" })} – {formatDay(week[week.length - 1], { day: "numeric", month: "short", year: "numeric" })}</h2>
            {!thisWeek && <button className="gd-act" onClick={() => goTo(today)}>{t("menus.thisWeek")}</button>}
            {!loading && !plan[today] && !isSunday(today) && <p className="fw-alert">{t("menus.noneToday")}</p>}
          </div>

          <div className="fw-scroll" aria-busy={loading}>
            <table className="fw-grid">
              <thead>
                <tr>
                  <td />
                  {week.map(d => (
                    <th key={d} scope="col" className={d === today ? "fw-now" : undefined}>
                      <span>{d === today ? t("common:time.today") : formatDay(d, { weekday: "short" })}</span>
                      <b>{d === today ? formatDay(d, { weekday: "short", day: "numeric" }) : Number(d.slice(8))}</b>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MEALS.map((meal, i) => {
                  const Icon = MEAL_ICONS[meal.type];
                  const name = translateValue("meal", meal.type);
                  return (
                    <tr key={meal.type}>
                      <th scope="row"><Icon size={17} strokeWidth={1.75} aria-hidden="true" />{name}</th>
                      {week.map((d, col) => {
                        const dish = plan[d]?.[meal.type];
                        const open = editing?.date === d && editing.i === i;
                        const cls = ["fw-cell", d === today && "fw-now", d < today && "fw-past", col > week.length - 3 && "fw-end", open && "fw-open"].filter(Boolean).join(" ");
                        return (
                          <td key={d} className={cls}>
                            {loading ? <span className="fw-ghost" /> : open ? (
                              <DishForm
                                meal={meal} dayLabel={short(d)} value={dish} dishes={dishes[meal.type] || []}
                                onSave={(next, byKey) => save(d, i, next, byKey)}
                                onCancel={() => { refocus.current = cellId(d, i); setEditing(null); }}
                              />
                            ) : mayEdit(d, i) ? (
                              <button id={cellId(d, i)} className={dish ? undefined : "fw-add"} onClick={() => setEditing({ date: d, i })}
                                aria-label={`${name}, ${short(d)}: ${dish?.itemName || t("menus.addDish")}`}>
                                {dish ? dish.itemName : <Plus size={16} aria-hidden="true" />}
                                {dish?.failed && <small>{t("menus.notSaved")}</small>}
                              </button>
                            ) : <span className="fw-text">{dish?.itemName || "–"}</span>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              {!loading && (can.create || can.delete) && (
                <tfoot>
                  <tr>
                    <td />
                    {week.map(d => {
                      const last = !plan[d] && d >= today && can.create && dayBefore(plan, d);
                      return (
                        <td key={d} className={d === today ? "fw-now" : undefined}>
                          {last && (
                            <button disabled={copying} onClick={() => onCopy([{ from: last, to: d }])} aria-label={`${short(d)}: ${t("menus.copyFrom", { date: short(last) })}`}>
                              <Copy size={14} aria-hidden="true" />{t("menus.copyFrom", { date: formatDay(last, { weekday: "short", day: "numeric" }) })}
                            </button>
                          )}
                          {plan[d] && can.delete && (
                            <button className="fw-clear" onClick={() => onClear(d)} aria-label={`${t("menus.clearDay")}, ${short(d)}`} title={t("menus.clearDay")}><Trash2 size={15} aria-hidden="true" /></button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </>
      )}

      {printing && <PrintWeek week={week} plan={plan} onDone={() => setPrinting(false)} />}
    </div>
  );
}
