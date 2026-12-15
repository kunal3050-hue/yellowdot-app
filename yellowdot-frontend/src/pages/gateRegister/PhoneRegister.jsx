/**
 * PhoneRegister.jsx — the Gate Register as a phone screen.
 *
 * One compact row per child, so a class fits on a screen instead of one card.
 * Display only: pages/ChildPresence.jsx owns the data, the filters and every
 * action, and shows the same "who is collecting?" sheet on both layouts.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X, ScanLine, MoreVertical, RefreshCw } from "lucide-react";
import { MobileBarActions } from "../../staffMobile/components/MobileBar";
import { avatarGradient, emptyStateFor, fmtTime, initials, stuCls, stuId, stuName, stuPhoto } from "./helpers";
import "./phoneRegister.css";

/** What the row says under the name, and how loudly. The parent's answer wins. */
function noteFor({ detail, approved, pending, rejected }) {
  const { status, time, collector, absent } = detail;
  if (status === "CHECKED_IN") {
    if (approved) return { tone: "good", text: `Parent approved ${approved.personName || "Unknown"}` };
    if (pending)  return { tone: "wait", text: "Waiting on parent" };
    if (rejected) return { tone: "bad",  text: `Parent said no to ${rejected.personName || "Unknown"}` };
    return { text: time ? `Arrived ${fmtTime(time)}` : "Present" };
  }
  if (status === "CHECKED_OUT") {
    const by = collector && collector !== "Staff" ? ` by ${collector}` : "";
    return { text: `Picked up${by}${time ? ` · ${fmtTime(time)}` : ""}` };
  }
  return absent ? { tone: "bad", text: "Absent today" } : null;
}

function Avatar({ stu }) {
  const photo = stuPhoto(stu);
  if (photo) return <img src={photo} alt="" className="gr-ava" />;
  return <span className="gr-ava" style={{ background: avatarGradient(stuName(stu)) }} aria-hidden="true">{initials(stuName(stu))}</span>;
}

function Row({ row, onCheckIn, onPickUp, onMore }) {
  const { stu, detail, busy } = row;
  const name = stuName(stu);
  const note = noteFor(row);
  return (
    <li className="gr-row">
      <Avatar stu={stu} />
      <div className="gr-info">
        <div className="gr-name">{name}</div>
        <div className="gr-meta">
          {note?.tone ? <span className={`gr-note gr-note--${note.tone}`}>{note.text}</span>
            : [note?.text, stuCls(stu)].filter(t => t && t !== "—").join(" · ")}
        </div>
      </div>
      {busy ? (
        <span className="gr-busy" role="status" aria-label="Saving" />
      ) : detail.status === "NOT_ARRIVED" ? (
        <button className="gr-act gr-act--in" onClick={() => onCheckIn(stu)} aria-label={`Check in ${name}`}>Check In</button>
      ) : detail.status === "CHECKED_IN" ? (
        <button className="gr-act gr-act--out" onClick={() => onPickUp(stu)} aria-label={`Start pickup for ${name}`}>Pick Up</button>
      ) : null}
      <button className="gr-more" onClick={onMore} aria-label={`More for ${name}`}><MoreVertical size={18} /></button>
    </li>
  );
}

/** A panel that slides up from the bottom edge and covers the dock. */
function Sheet({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="gr-scrim" onClick={onClose}>
      <div className="gr-sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onClick={e => e.stopPropagation()}>
        <div className="gr-sheet-head">
          <h2>{title}</h2>
          <button className="gr-more" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

export default function PhoneRegister({
  loading, error, onRetry, rows, total,
  filters, statusFilter, onStatusFilter, classes, classFilter, onClassFilter,
  search, onSearch, canMark, onCheckIn, onPickUp, onAction, activity, scanner,
}) {
  const [searching, setSearching] = useState(!!search);
  const [menuId, setMenuId] = useState(null);       // studentId whose actions are open
  const [showActivity, setShowActivity] = useState(false);
  const menuRow = menuId && rows.find(r => stuId(r.stu) === menuId);

  function toggleSearch() {
    if (searching) onSearch("");
    setSearching(v => !v);
  }
  function act(action) {
    setMenuId(null);
    onAction(menuRow.stu, action);
  }

  return (
    <div className="gr">
      <MobileBarActions>
        <button type="button" className="yd-mbar-btn" onClick={toggleSearch} aria-pressed={searching} aria-label="Search">
          <Search size={20} />
        </button>
        <button type="button" className="yd-mbar-btn" onClick={scanner.onToggle} aria-label="Scan a badge">
          <ScanLine size={20} />
        </button>
        <button type="button" className="yd-mbar-btn" onClick={() => setShowActivity(true)} aria-label="Today's activity and refresh">
          <MoreVertical size={20} />
        </button>
      </MobileBarActions>

      <div className="gr-tools">
        {searching && (
          <div className="gr-search">
            <Search size={16} aria-hidden="true" />
            <input
              autoFocus type="search" enterKeyHint="search"
              placeholder="Name, parent or phone"
              aria-label="Search students"
              value={search} onChange={e => onSearch(e.target.value)}
            />
          </div>
        )}
        <div className="gr-chips">
          {classes.length > 1 && (
            <select
              className={`gr-chip gr-chip--class${classFilter ? " gr-chip--set" : ""}`}
              value={classFilter} onChange={e => onClassFilter(e.target.value)} aria-label="Filter by class"
            >
              <option value="">All classes</option>
              {classes.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          {filters.map(f => (
            <button
              key={f.key} type="button"
              className={`gr-chip${f.key === "PENDING_APPROVAL" && f.count > 0 ? " gr-chip--alert" : ""}`}
              aria-pressed={statusFilter === f.key}
              onClick={(e) => { onStatusFilter(f.key); e.currentTarget.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" }); }}
            >
              {f.label} <b>{f.count}</b>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <ul className="gr-list" aria-label="Loading">
          {Array.from({ length: 7 }, (_, i) => <li key={i} className="gr-row gr-row--ghost"><span className="gr-ava" /><span className="gr-bar" /></li>)}
        </ul>
      ) : error ? (
        <div className="gr-empty" role="alert">
          <p>{error}</p>
          <button className="gr-act gr-act--plain" onClick={onRetry}>Try again</button>
        </div>
      ) : rows.length === 0 ? (
        <div className="gr-empty"><p>{emptyStateFor(statusFilter, search, classFilter).text}</p></div>
      ) : (
        <>
          <ul className="gr-list">
            {rows.map(row => (
              <Row key={stuId(row.stu)} row={row} onCheckIn={onCheckIn} onPickUp={onPickUp} onMore={() => setMenuId(stuId(row.stu))} />
            ))}
          </ul>
          {rows.length < total && <p className="gr-count">{rows.length} of {total} students</p>}
        </>
      )}

      {menuRow && (
        <Sheet title={stuName(menuRow.stu)} onClose={() => setMenuId(null)}>
          {menuRow.detail.status === "NOT_ARRIVED" && canMark && !menuRow.detail.absent && (
            <button className="gr-item" onClick={() => act("absent")}>Mark absent</button>
          )}
          <button className="gr-item" onClick={() => act("view")}>View student</button>
          <button className="gr-item" onClick={() => act("attHist")}>Attendance history</button>
          <button className="gr-item" onClick={() => act("pickHist")}>Pickup history</button>
        </Sheet>
      )}

      {showActivity && (
        <Sheet title="Today's activity" onClose={() => setShowActivity(false)}>
          {activity.length === 0 ? <p className="gr-none">No one has arrived or left yet.</p> : (
            <ul className="gr-feed">
              {activity.map((ev, i) => (
                <li key={i}><span><b>{ev.name}</b> {ev.action}</span><time>{fmtTime(ev.time)}</time></li>
              ))}
            </ul>
          )}
          <button className="gr-item gr-item--refresh" onClick={() => { setShowActivity(false); onRetry(); }}>
            <RefreshCw size={16} /> Refresh now
          </button>
        </Sheet>
      )}

      {scanner.open && createPortal(
        <div className="gr-scan" role="dialog" aria-modal="true" aria-label="Scan a badge">
          <button className="gr-scan-close" onClick={scanner.onToggle} aria-label="Close scanner"><X size={24} /></button>
          <p>Point the camera at a student&rsquo;s QR badge</p>
          <div id="cp-qr-viewport" className="gr-scan-view" />
          <div role="status" className={`gr-scan-msg${scanner.result ? ` gr-scan-msg--${scanner.result.action}` : ""}`}>
            {scanner.error || scanner.result?.message}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
