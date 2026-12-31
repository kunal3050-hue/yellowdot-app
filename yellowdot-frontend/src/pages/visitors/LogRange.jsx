/** LogRange.jsx — the days the visitor log shows, on the phone and the desktop. */
import { useTranslation } from "react-i18next";
import { fitRange } from "./visitorMeta";
import "./visitors.css";

export default function LogRange({ range, onRange }) {
  const { t } = useTranslation("staff");
  const day = (key, label) => (
    <input type="date" aria-label={label} value={range[key]}
      onChange={e => e.target.value && onRange(r => fitRange(r, key, e.target.value))} />
  );
  return (
    <div className="vz-range">
      {day("from", t("visitors.from"))}<span>{t("visitors.to")}</span>{day("to", t("visitors.to"))}
    </div>
  );
}
