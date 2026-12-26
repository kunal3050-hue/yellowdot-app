/**
 * PhoneUI.jsx — what the staff phone app's module screens are built from:
 * title-bar buttons, filter chips, one-line rows and bottom sheets.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X } from "lucide-react";
import { avatarGradient, initials } from "../../pages/gateRegister/helpers";
import "./phoneUI.css";
import { useTranslation } from "react-i18next";

/** The classes the given children are really in, for a class filter. */
// eslint-disable-next-line react-refresh/only-export-components
export function classesOf(students) {
  return [...new Set(students.map(s => s.Class || s.class || "").filter(Boolean))].sort();
}

export function BarButton({ icon: Icon, label, onClick, pressed }) {
  return (
    <button type="button" className="yd-mbar-btn" onClick={onClick} aria-label={label} aria-pressed={pressed}>
      <Icon size={20} />
    </button>
  );
}

/** Search that hides behind a title-bar icon. Place `button` and `field`. */
// eslint-disable-next-line react-refresh/only-export-components
export function useSearch(value, onChange, placeholder) {
  const { t } = useTranslation("staff");
  const [open, setOpen] = useState(!!value);
  function toggle() {
    if (open) onChange("");
    setOpen(!open);
  }
  return {
    button: <BarButton icon={Search} label={t("ui.search")} onClick={toggle} pressed={open} />,
    field: open && (
      <div className="pu-search">
        <Search size={16} aria-hidden="true" />
        <input
          autoFocus type="search" enterKeyHint="search" placeholder={placeholder} aria-label={t("ui.search")}
          value={value} onChange={e => onChange(e.target.value)}
        />
      </div>
    ),
  };
}

/** The strip under the title bar; it stays put while the list scrolls. */
export function PhoneTools({ search, children }) {
  return (
    <div className="pu-tools">
      {search}
      <div className="pu-chips">{children}</div>
    </div>
  );
}

export function Chip({ label, count, active, alert, onClick }) {
  function press(e) {
    onClick();
    e.currentTarget.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }
  return (
    <button type="button" className={`pu-chip${alert ? " pu-chip--alert" : ""}`} aria-pressed={active} onClick={press}>
      {label}{count != null && <> <b>{count}</b></>}
    </button>
  );
}

/** `all` is the value that means "every class"; null when one must be chosen. */
export function ClassSelect({ classes, value, onChange, all = "" }) {
  const { t } = useTranslation("staff");
  if (classes.length < 2) return null;
  return (
    <select
      className={`pu-chip pu-chip--class${all !== null && value !== all ? " pu-chip--set" : ""}`}
      value={value} onChange={e => onChange(e.target.value)} aria-label={t("ui.class")}
    >
      {all !== null && <option value={all}>{t("ui.allClasses")}</option>}
      {classes.map(c => <option key={c} value={c}>{c}</option>)}
    </select>
  );
}

export function Avatar({ name, photo }) {
  if (photo) return <img src={photo} alt="" className="pu-ava" />;
  return <span className="pu-ava" style={{ background: avatarGradient(name) }} aria-hidden="true">{initials(name)}</span>;
}

export function GhostList() {
  const { t } = useTranslation("staff");
  return (
    <ul className="pu-list" aria-label={t("ui.loading")}>
      {Array.from({ length: 7 }, (_, i) => <li key={i} className="pu-row pu-row--ghost"><span className="pu-ava" /><span className="pu-bar" /></li>)}
    </ul>
  );
}

export function Empty({ children }) {
  return <div className="pu-empty">{children}</div>;
}

export function Problem({ text, onRetry }) {
  const { t } = useTranslation("common");
  return (
    <div className="pu-empty" role="alert">
      <p>{text}</p>
      <button className="pu-act pu-act--plain" onClick={onRetry}>{t("common:actions.retry")}</button>
    </div>
  );
}

/** A panel that slides up from the bottom edge and covers the dock. */
export function Sheet({ title, onClose, children }) {
  const { t } = useTranslation("common");
  const ref = useRef(null);
  // Once, on opening. Pages with a running clock re-render every second, and
  // taking focus again then would pull it out of a field being typed in.
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="pu-scrim" onClick={onClose}>
      <div className="pu-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={e => e.stopPropagation()}>
        <div className="pu-sheet-head">
          <h2>{title}</h2>
          <button className="pu-more" onClick={onClose} aria-label={t("common:actions.close")}><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}
