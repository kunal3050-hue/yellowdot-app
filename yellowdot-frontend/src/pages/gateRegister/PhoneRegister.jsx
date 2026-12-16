/**
 * PhoneRegister.jsx — the Gate Register as a phone screen.
 *
 * One compact row per child, so a class fits on a screen instead of one card.
 * Display only: pages/ChildPresence.jsx owns the data, the filters and every
 * action, and shows the same "who is collecting?" sheet on both layouts.
 */
import { useState } from "react";
import { createPortal } from "react-dom";
import { X, ScanLine, MoreVertical, RefreshCw } from "lucide-react";
import { MobileBarActions } from "../../staffMobile/components/MobileBar";
import { Avatar, BarButton, Chip, ClassSelect, GhostList, PhoneTools, Problem, Sheet, useSearch } from "../../staffMobile/components/PhoneUI";
import { emptyStateFor, fmtTime, stuCls, stuId, stuName, stuPhoto } from "./helpers";
import "./phoneRegister.css";

/** What the row says under the name, and how loudly. The parent's answer wins. */
function noteFor({ detail, approved, pending, rejected }) {
  const { status, time, collector, absent } = detail;
  if (status === "CHECKED_IN") {
    if (approved) return { tone: "good", text: `Parent approved ${approved.personName || "Unknown"}` };
    if (pending)  return { tone: "wait", text: "Waiting on parent" };
    if (rejected) return { tone: "bad",  text: `Parent said no to ${rejected.personName || "Unknown"}` };
    return { good: true, text: time ? `In at ${fmtTime(time)}` : "Present" };
  }
  if (status === "CHECKED_OUT") {
    const by = collector && collector !== "Staff" ? ` by ${collector}` : "";
    return { text: `Picked up${by}${time ? ` · ${fmtTime(time)}` : ""}` };
  }
  return absent ? { tone: "bad", text: "Absent today" } : null;
}

function Row({ row, onCheckIn, onPickUp, onMore }) {
  const { stu, detail, busy } = row;
  const name = stuName(stu);
  const note = noteFor(row);
  const cls = stuCls(stu) === "—" ? "" : stuCls(stu);
  return (
    <li className="pu-row">
      <Avatar name={name} photo={stuPhoto(stu)} />
      <div className="pu-info">
        <div className="pu-name">{name}</div>
        <div className="pu-meta">
          {note?.tone ? <span className={`pu-note pu-note--${note.tone}`}>{note.text}</span>
            : <>{note && <span className={note.good ? "gr-in" : undefined}>{note.text}</span>}{note && cls && " · "}{cls}</>}
        </div>
      </div>
      {busy ? (
        <span className="pu-busy" role="status" aria-label="Saving" />
      ) : detail.status === "NOT_ARRIVED" ? (
        <button className="pu-act pu-act--in" onClick={() => onCheckIn(stu)} aria-label={`Check in ${name}`}>Check in</button>
      ) : detail.status === "CHECKED_IN" ? (
        <button className={`pu-act ${row.approved ? "pu-act--out" : "gr-quiet"}`} onClick={() => onPickUp(stu)} aria-label={`Start pickup for ${name}`}>Pick up</button>
      ) : null}
      <button className="pu-more" onClick={onMore} aria-label={`More for ${name}`}><MoreVertical size={18} /></button>
    </li>
  );
}

/** Short enough for the everyday filters to fit a phone without scrolling. */
const SHORT = { NOT_ARRIVED: "Not in", CHECKED_OUT: "Picked up", PENDING_APPROVAL: "Waiting on parent" };

export default function PhoneRegister({
  loading, error, onRetry, rows, total, arrived, here,
  filters, statusFilter, onStatusFilter, classes, classFilter, onClassFilter,
  search, onSearch, canMark, onCheckIn, onPickUp, onAction, activity, scanner,
}) {
  const searchBox = useSearch(search, onSearch, "Name, parent or phone");
  const [menuId, setMenuId] = useState(null);       // studentId whose actions are open
  const [showActivity, setShowActivity] = useState(false);
  const menuRow = menuId && rows.find(r => stuId(r.stu) === menuId);

  function act(action) {
    setMenuId(null);
    onAction(menuRow.stu, action);
  }

  return (
    <div className="pu gr">
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={ScanLine} label="Scan a badge" onClick={scanner.onToggle} />
        <BarButton icon={MoreVertical} label="Today's activity and refresh" onClick={() => setShowActivity(true)} />
      </MobileBarActions>

      {!loading && !error && total > 0 && (
        <div className="gr-day">
          <p><span><b>{arrived} of {total}</b> arrived</span>{here < arrived && <span><b>{here}</b> still here</span>}</p>
          <div className="gr-day-bar" aria-hidden="true"><i style={{ width: `${(arrived / total) * 100}%` }} /></div>
        </div>
      )}

      <PhoneTools search={searchBox.field}>
        <ClassSelect classes={classes} value={classFilter} onChange={onClassFilter} />
        {filters.map(f => (
          <Chip
            key={f.key} label={SHORT[f.key] || f.label} count={f.key === "PENDING_APPROVAL" && f.count > 0 ? f.count : null}
            active={statusFilter === f.key} alert={f.key === "PENDING_APPROVAL" && f.count > 0}
            onClick={() => onStatusFilter(f.key)}
          />
        ))}
      </PhoneTools>

      {loading ? (
        <GhostList />
      ) : error ? (
        <Problem text={error} onRetry={onRetry} />
      ) : rows.length === 0 ? (
        <div className="pu-empty"><p>{emptyStateFor(statusFilter, search, classFilter).text}</p></div>
      ) : (
        <>
          <ul className="pu-list">
            {rows.map(row => (
              <Row key={stuId(row.stu)} row={row} onCheckIn={onCheckIn} onPickUp={onPickUp} onMore={() => setMenuId(stuId(row.stu))} />
            ))}
          </ul>
          {rows.length < total && <p className="pu-count">{rows.length} of {total} students</p>}
        </>
      )}

      {menuRow && (
        <Sheet title={stuName(menuRow.stu)} onClose={() => setMenuId(null)}>
          {menuRow.detail.status === "NOT_ARRIVED" && canMark && !menuRow.detail.absent && (
            <button className="pu-item" onClick={() => act("absent")}>Mark absent</button>
          )}
          <button className="pu-item" onClick={() => act("view")}>View student</button>
          <button className="pu-item" onClick={() => act("attHist")}>Attendance history</button>
          <button className="pu-item" onClick={() => act("pickHist")}>Pickup history</button>
        </Sheet>
      )}

      {showActivity && (
        <Sheet title="Today's activity" onClose={() => setShowActivity(false)}>
          {activity.length === 0 ? <p className="pu-none">No one has arrived or left yet.</p> : (
            <ul className="pu-feed">
              {activity.map((ev, i) => (
                <li key={i}><span><b>{ev.name}</b> {ev.action}</span><time>{fmtTime(ev.time)}</time></li>
              ))}
            </ul>
          )}
          <button className="pu-item pu-item--refresh" onClick={() => { setShowActivity(false); onRetry(); }}>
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
