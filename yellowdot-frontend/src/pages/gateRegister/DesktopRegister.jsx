/**
 * DesktopRegister.jsx — the Gate Register on a desktop or tablet.
 *
 * The day's numbers are the filters, so each count appears once, and every
 * child is a compact row, so a whole class is on screen without scrolling.
 * Display only, like PhoneRegister.jsx: pages/ChildPresence.jsx owns the data,
 * the filters and every action.
 */
import { useEffect, useState } from "react";
import { Activity, MoreVertical, RefreshCw, ScanLine, Search, UserPlus, X } from "lucide-react";
import Button from "../../components/ui/Button";
import Drawer from "../../components/ui/Drawer";
import PageHeader from "../../components/ui/PageHeader";
import { avatarGradient, emptyStateFor, fmtTime, initials, noteFor, stuCls, stuId, stuName, stuPhoto } from "./helpers";
import "./desktopRegister.css";

function RowMenu({ row, canMark, onAct }) {
  const { status, absent } = row.detail;
  return (
    <div className="gd-menu" onClick={e => e.stopPropagation()}>
      {status === "NOT_ARRIVED" && canMark && !absent && (
        <button onClick={() => onAct("absent")}>Mark absent</button>
      )}
      <button onClick={() => onAct("view")}>View student</button>
      <button onClick={() => onAct("attHist")}>Attendance history</button>
      <button onClick={() => onAct("pickHist")}>Pickup history</button>
    </div>
  );
}

function Row({ row, canMark, menuOpen, onMenu, onCheckIn, onPickUp, onAct }) {
  const { stu, detail, busy } = row;
  const name  = stuName(stu);
  const photo = stuPhoto(stu);
  const cls   = stuCls(stu) === "—" ? "" : stuCls(stu);
  const note  = noteFor(row);
  const tone  = note?.tone || (note?.good ? "in" : null);
  return (
    <li className={`gd-row${menuOpen ? " gd-row--open" : ""}`}>
      {photo
        ? <img src={photo} alt="" className="gd-ava" />
        : <span className="gd-ava" style={{ background: avatarGradient(name) }} aria-hidden="true">{initials(name)}</span>}
      <div className="gd-info">
        <div className="gd-name">{name}</div>
        <div className="gd-meta">
          {cls}{cls && note && " · "}
          {note && <span className={tone ? `gd-note--${tone}` : undefined}>{note.text}</span>}
        </div>
      </div>
      {busy ? (
        <span className="gd-busy" role="status" aria-label="Saving" />
      ) : detail.status === "NOT_ARRIVED" ? (
        <button className="gd-act gd-act--in" onClick={() => onCheckIn(stu)} aria-label={`Check in ${name}`}>Check in</button>
      ) : detail.status === "CHECKED_IN" ? (
        <button className={`gd-act${row.approved ? " gd-act--ready" : ""}`} onClick={() => onPickUp(stu)} aria-label={`Start pickup for ${name}`}>Pick up</button>
      ) : null}
      <div className="gd-more-wrap">
        <button
          className="gd-more" aria-label={`More for ${name}`} aria-expanded={menuOpen}
          onClick={e => { e.stopPropagation(); onMenu(menuOpen ? null : stuId(stu)); }}
        >
          <MoreVertical size={17} />
        </button>
        {menuOpen && <RowMenu row={row} canMark={canMark} onAct={onAct} />}
      </div>
    </li>
  );
}

function ScanPanel({ scanner }) {
  return (
    <section className="gd-scan" aria-label="Scan a badge">
      <button className="gd-scan-close" onClick={scanner.onToggle} aria-label="Close scanner"><X size={18} /></button>
      <p>Point the camera at a student&rsquo;s QR badge</p>
      <div id="cp-qr-viewport" className="gd-scan-view" />
      <div role="status" className={`gd-scan-msg${scanner.result ? ` gd-scan-msg--${scanner.result.action}` : ""}`}>
        {scanner.error || scanner.result?.message}
      </div>
    </section>
  );
}

export default function DesktopRegister({
  loading, error, onRetry, rows, total, arrived,
  filters, statusFilter, onStatusFilter, classes, classFilter, onClassFilter,
  search, onSearch, searchRef, canMark, onCheckIn, onPickUp, onAction, onVisitor, activity, scanner,
}) {
  const [menuId, setMenuId] = useState(null);       // studentId whose ⋮ menu is open
  const [showActivity, setShowActivity] = useState(false);

  useEffect(() => {
    if (!menuId) return;
    const close = () => setMenuId(null);
    const onKey = e => { if (e.key === "Escape") close(); };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuId]);

  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  const ready = !loading && !error;

  return (
    <div className="gd">
      <PageHeader
        title="Gate Register"
        subtitle={ready && total > 0 ? `${today} · ${arrived} of ${total} arrived` : today}
        actions={<>
          <Button variant="outline" size="md" icon onClick={onRetry} aria-label="Refresh" title="Refresh"><RefreshCw size={15} /></Button>
          <Button variant="outline" size="md" leftIcon={<Activity size={15} />} onClick={() => setShowActivity(true)}>Activity</Button>
          {onVisitor && <Button variant="outline" size="md" leftIcon={<UserPlus size={15} />} onClick={onVisitor}>Add visitor</Button>}
          <Button variant="primary" size="md" leftIcon={<ScanLine size={15} />} onClick={scanner.onToggle} aria-pressed={scanner.open}>Scan badge</Button>
        </>}
      />

      {scanner.open && <ScanPanel scanner={scanner} />}

      <div className="gd-stats" role="group" aria-label="Filter by status">
        {filters.map(f => (
          <button
            key={f.key} className={`gd-stat gd-stat--${f.key}${f.count > 0 ? " gd-stat--some" : ""}`}
            aria-pressed={statusFilter === f.key} onClick={() => onStatusFilter(f.key)}
          >
            <b>{ready ? f.count : "–"}</b>
            <span>{f.label}</span>
          </button>
        ))}
      </div>

      <div className="gd-tools">
        <div className="gd-search">
          <Search size={16} aria-hidden="true" />
          <input
            ref={searchRef} value={search} onChange={e => onSearch(e.target.value)}
            placeholder="Search by child, parent or phone number" aria-label="Search students"
          />
          {search
            ? <button onClick={() => { onSearch(""); searchRef.current?.focus(); }} aria-label="Clear search"><X size={14} /></button>
            : <kbd aria-hidden="true">/</kbd>}
        </div>
        <select value={classFilter} onChange={e => onClassFilter(e.target.value)} aria-label="Filter by class">
          <option value="">All classes</option>
          {classes.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      {loading ? (
        <ul className="gd-list" aria-label="Loading">
          {Array.from({ length: 12 }, (_, i) => <li key={i} className="gd-row gd-row--ghost"><span className="gd-ava" /><span className="gd-bar" /></li>)}
        </ul>
      ) : error ? (
        <div className="gd-empty" role="alert">
          <p>{error}</p>
          <Button variant="outline" size="md" onClick={onRetry}>Try again</Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="gd-empty"><p>{emptyStateFor(statusFilter, search, classFilter).text}</p></div>
      ) : (
        <>
          {(search || classFilter) && <p className="gd-count">Showing {rows.length} of {total} students</p>}
          <ul className="gd-list">
            {rows.map(row => {
              const id = stuId(row.stu);
              return (
                <Row
                  key={id} row={row} canMark={canMark} menuOpen={menuId === id} onMenu={setMenuId}
                  onCheckIn={onCheckIn} onPickUp={onPickUp}
                  onAct={action => { setMenuId(null); onAction(row.stu, action); }}
                />
              );
            })}
          </ul>
        </>
      )}

      <Drawer isOpen={showActivity} onClose={() => setShowActivity(false)} title="Today's activity" width={400}>
        {activity.length === 0 ? <p className="gd-none">No one has arrived or left yet.</p> : (
          <ul className="gd-feed">
            {activity.map((ev, i) => (
              <li key={i}><span><b>{ev.name}</b> {ev.action}</span><time>{fmtTime(ev.time)}</time></li>
            ))}
          </ul>
        )}
      </Drawer>
    </div>
  );
}
