/**
 * PrintWeek.jsx — the week's menu on one A4 sheet, for the kitchen or the notice
 * board. Opens the print dialog as soon as it is on the page; on screen it is
 * hidden (foodMenu.css), and while it is there nothing else is printed.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { translateValue } from "../../i18n/values";
import settingsService from "../../services/settingsService";
import { formatDay } from "../../staffMobile/components/phoneFood";
import { MEALS } from "./menuPlan";

export default function PrintWeek({ week, plan, onDone }) {
  const { t } = useTranslation("staff");
  const done = useRef(onDone);
  const [school, setSchool] = useState(null);   // null until known; the sheet waits for it
  useEffect(() => { done.current = onDone; }, [onDone]);
  useEffect(() => {
    let live = true;
    settingsService.getAll()
      .then(s => s?.branding?.reportHeader || s?.school?.name || "", () => "")
      .then(name => { if (live) setSchool(name); });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (school === null) return undefined;
    const finish = () => done.current();
    window.addEventListener("afterprint", finish);
    // Later, not now: in development effects run twice, and one dialog is enough.
    const timer = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(timer); window.removeEventListener("afterprint", finish); };
  }, [school]);

  const date = (d, options) => formatDay(d, { day: "numeric", month: "short", ...options });
  return createPortal(
    <div className="fw-print">
      <h1>{t("menus.title")}</h1>
      <p>{school && `${school} · `}{date(week[0])} – {date(week[week.length - 1], { year: "numeric" })}</p>
      <table>
        <thead><tr><td />{week.map(d => <th key={d}>{date(d, { weekday: "short" })}</th>)}</tr></thead>
        <tbody>
          {MEALS.filter(m => week.some(d => plan[d]?.[m.type])).map(m => (
            <tr key={m.type}>
              <th>{translateValue("meal", m.type)}</th>
              {week.map(d => <td key={d}>{plan[d]?.[m.type]?.itemName || ""}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>,
    document.body
  );
}
