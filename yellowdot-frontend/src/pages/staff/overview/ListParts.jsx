/** ListParts.jsx — what the staff lists share: the counts, the menus, today's pill and the message bar. */
import { useEffect, useRef, useState } from "react";
import { fmtTime } from "../attendance/_shared";

/** The counts are the views. `views`: [{id, label, list, warn?}] */
export function Views({ views, current, onPick }) {
  if (views.length < 2) return null;
  return (
    <div className="so-views" role="group" aria-label="Show">
      {views.map(v => (
        <button key={v.id} type="button" className={`so-view ${v.warn && v.list.length ? "so-view--warn" : ""}`} aria-pressed={current === v.id} onClick={() => onPick(v.id)}>
          <b>{v.list.length}</b><span>{v.label}</span>
        </button>
      ))}
    </div>
  );
}

function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return { open, setOpen, ref };
}

/** The ⋯ of one row. `items`: [[label, fn]] */
export function MoreMenu({ name, items }) {
  const { open, setOpen, ref } = useMenu();
  if (!items.length) return <span />;
  return (
    <div className="so-more" ref={ref} onClick={e => e.stopPropagation()}>
      <button type="button" aria-label={`More for ${name}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)}>⋯</button>
      {open && (
        <div className="so-menu" role="menu">
          {items.map(([label, go]) => (
            <button key={label} type="button" role="menuitem" onClick={() => { setOpen(false); go(); }}>{label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A button that opens a menu. With `value`, the items are choices and the picked one is ticked. */
export function DropMenu({ label, items, value, primary = false, disabled = false }) {
  const { open, setOpen, ref } = useMenu();
  const choice = value !== undefined;
  const picked = choice && value !== "" ? items.find(i => i.id === value)?.label : "";
  return (
    <div className="so-drop" ref={ref}>
      <button type="button" className={`so-btn ${primary ? "so-btn--y" : ""} ${picked ? "so-btn--on" : ""}`} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(o => !o)}>
        {picked ? `${label}: ${picked}` : label}<span aria-hidden="true" className="so-caret">▾</span>
      </button>
      {open && (
        <div className="so-menu" role="menu">
          {items.map(i => (
            <button key={i.id ?? i.label} type="button" role={choice ? "menuitemradio" : "menuitem"} aria-checked={choice ? i.id === value : undefined} disabled={i.disabled}
              onClick={() => { setOpen(false); i.go(); }}>
              {i.label}{choice && i.id === value && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function TodayPill({ day, short = false }) {
  switch (day.state) {
    case "in":     return <span className="so-pill so-pill--ok">{short ? (day.status === "half_day" ? "Half day" : "In") : day.checkIn ? `In since ${fmtTime(day.checkIn)}` : "Marked present"}</span>;
    case "left":   return <span className="so-pill so-pill--grey">{short ? "Left" : `Left at ${fmtTime(day.checkOut)}`}</span>;
    case "leave":  return <span className="so-pill so-pill--blue">{short ? "On leave" : "On leave today"}</span>;
    case "wfh":    return <span className="so-pill so-pill--ok">Working from home</span>;
    case "off":    return <span className="so-pill so-pill--grey">Day off</span>;
    case "absent": return <span className="so-pill so-pill--warn">{short ? "Absent" : "Marked absent"}</span>;
    default:       return <span className="so-pill so-pill--grey">Not in yet</span>;
  }
}

export function NoticeBar({ notice }) {
  if (!notice) return null;
  return (
    <div className={`so-toast ${notice.bad ? "so-toast--bad" : ""}`} role="status">
      {notice.msg}{notice.undo && <button type="button" onClick={notice.undo}>Undo</button>}
    </div>
  );
}
