/** StaffPanel.jsx — one employee, open beside the staff list: contact, today, leave left, record checklist. */
import { useEffect, useRef, useState } from "react";
import leaveService from "../../../services/leaveService";
import { telLink, whatsappLink } from "../../../utils/phoneLinks";
import { fmtTime } from "../attendance/_shared";
import { FIELDS, FIELD_LABELS, Face, centreName, fullDate, shortDate } from "./overviewFormat";

// Maternity and paternity leave are not a day-to-day balance; the Leave page has them.
const LONG_LEAVE = new Set(["ML", "PL"]);

const LOGIN = { active: "Can sign in", invitation_sent: "Invite sent, not used yet", disabled: "Turned off", not_linked: "No login yet" };

function dayText(d) {
  switch (d.state) {
    case "in":     return [d.checkIn ? `In since ${fmtTime(d.checkIn)}` : "Marked present", d.checkIn ? (d.late ? "Came late" : "On time") : ""];
    case "left":   return [`Left at ${fmtTime(d.checkOut)}`, d.checkIn ? `Came at ${fmtTime(d.checkIn)}` : ""];
    case "leave":  return ["On leave today", ""];
    case "wfh":    return ["Working from home", ""];
    case "off":    return ["Day off", ""];
    case "absent": return ["Marked absent", "Change it on the Attendance page"];
    default:       return ["Not in yet", ""];
  }
}

function valueOf(field, p) {
  const r = p.record;
  if (p.missing.includes(field)) {
    return field === "centre" && p.centreIssue === "unknown" ? `Saved as “${r.centerId}”, which is not a centre` : "Not added";
  }
  return {
    centre: r.centerId ? centreName(r.centerId) : "—", role: p.roleName, phone: r.mobile, birthday: shortDate(r.dob), joiningDate: fullDate(r.joiningDate),
    emergencyContact: [r.emergencyContact.name, r.emergencyContact.mobile].filter(Boolean).join(" · "),
  }[field];
}

export default function StaffPanel({ person, can, action, onAction, busy, onFix, onProfile, onClose }) {
  const [leaveLeft, setLeaveLeft] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    // On a narrow window the panel sits under the list, out of sight.
    if (window.matchMedia("(max-width: 1360px)").matches) ref.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);
  useEffect(() => {
    if (!can.leave) return undefined;
    let live = true;
    leaveService.balancesForStaff(person.staffId)
      .then(r => { if (live) setLeaveLeft((r.balances || []).filter(b => b.entitled > 0 && !LONG_LEAVE.has(b.leaveCode)).map(b => `${b.remaining} ${b.leaveName.replace(/ leave$/i, "").toLowerCase()}`).join(" · ") || "None set up"); })
      .catch(() => { if (live) setLeaveLeft("Could not load"); });
    return () => { live = false; };
  }, [can.leave, person.staffId]);

  const phone = person.record?.mobile;
  const whatsapp = whatsappLink(phone);
  const today = person.today && dayText(person.today);
  const done = can.records ? FIELDS.length - person.missing.length : 0;

  return (
    <section ref={ref} className="so-card so-panel" aria-label={person.name}>
      <div className="so-ph">
        <Face name={person.name} photoUrl={person.photoUrl} large />
        <div><h2>{person.name}</h2><span className="so-soft">{[person.roleName || "No role set", ...person.classrooms].join(" · ")}</span></div>
        <button type="button" className="so-close" aria-label="Close" onClick={onClose}>×</button>
      </div>
      <div className="so-contact">
        {phone && <a className="so-btn so-btn--sm" href={telLink(phone)}>Call</a>}
        {whatsapp && <a className="so-btn so-btn--sm" href={whatsapp} target="_blank" rel="noreferrer">WhatsApp</a>}
        <button type="button" className="so-btn so-btn--sm so-push" onClick={onProfile}>Full profile ›</button>
      </div>

      {(today || can.leave || can.records) && (
        <div className="so-sec">
          <h3>Today</h3>
          {today && (
            <div className="so-line">
              <div><b>{today[0]}</b>{today[1] && <span className="so-soft">{today[1]}</span>}</div>
              {action && <button type="button" className="so-btn so-btn--sm" disabled={busy} onClick={() => onAction(action.does)}>{action.label}</button>}
            </div>
          )}
          {can.leave && <div className="so-line"><div><b>Leave left this year</b><span className="so-soft">{leaveLeft ?? "Loading…"}</span></div></div>}
          {can.records && <div className="so-line"><div><b>Login</b><span className="so-soft">{LOGIN[person.record.loginStatus] || LOGIN.not_linked}</span></div></div>}
        </div>
      )}

      {can.records && (
        <div className="so-sec">
          <h3>Record <span>{done} of {FIELDS.length} done</span></h3>
          {[...FIELDS].sort((a, b) => person.missing.includes(b) - person.missing.includes(a)).map(f => {
            const missing = person.missing.includes(f);
            const wrong = f === "centre" && person.centreIssue === "unknown";
            return (
              <div className="so-line" key={f}>
                <span className={`so-tick ${missing ? "" : "so-tick--done"}`} role="img" aria-label={missing ? "Missing" : "Done"}>{missing ? "" : "✓"}</span>
                <div><b>{FIELD_LABELS[f]}</b><span className="so-soft">{valueOf(f, person)}</span></div>
                {missing && <button type="button" className={`so-btn so-btn--sm ${f === "centre" || f === "role" ? "so-btn--y" : ""}`} aria-label={`${wrong ? "Fix" : "Add"} ${FIELD_LABELS[f].toLowerCase()}`} onClick={() => onFix(f)}>{wrong ? "Fix" : "Add"}</button>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
