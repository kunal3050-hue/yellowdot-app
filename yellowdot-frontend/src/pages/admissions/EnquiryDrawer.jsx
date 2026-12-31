/**
 * EnquiryDrawer.jsx — one family: who, where they stand, what to do next.
 *
 * Top to bottom: the parent with Call and WhatsApp; the stages as steps
 * (click one to move there); a Next box with the one button for the next
 * step and "call again on" for when it isn't time yet; the details; a line
 * to log a call, note or visit; the history. Edit details, Mark lost and
 * Reopen are in the ⋯ menu. The page owns the Admit, Lost and Book tour
 * dialogs (the rows use them too) and hears of every change via onChanged.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Phone, MessageCircle, MoreHorizontal, Pencil, XCircle, RotateCcw, MessageSquare, PhoneCall, Footprints, ArrowRight, UserCheck, Sparkles, Mail } from "lucide-react";
import { Drawer, useToast } from "../../components/ui";
import enquiryService, { enquiryError } from "../../services/enquiryService";
import { schoolToday } from "../../utils/schoolDate";
import Face from "./Face";
import {
  ACTIVITY_LABEL, labelOf, fmtDate, fmtMonth, ageText, dayText, nextStep, whatsappLink, addDays, OPEN_FLOW,
} from "./admissionsMeta";

const ICON = { call: PhoneCall, note: MessageSquare, tour: Footprints, stage_change: ArrowRight, admitted: UserCheck, created: Sparkles };
const PLACEHOLDER = { call: "What did they say?", note: "Add a note", tour: "How did the visit go?" };

export default function EnquiryDrawer({ id, refreshKey, meta, onClose, onChanged, onEdit, onAct, onMove, onLose }) {
  const { show: toast } = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [entry, setEntry] = useState({ type: "call", text: "" });
  const [menu, setMenu] = useState(false);
  const logRef = useRef(null);
  const today = schoolToday();

  const load = useCallback(async () => {
    if (!id) return;
    setError("");
    try { setData(await enquiryService.get(id)); }
    catch (e) { setError(enquiryError(e, "Could not load this family.")); }
  }, [id]);
  // A different family: start clean.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- resets the panel when another family opens
  useEffect(() => { setData(null); setMenu(false); setEntry({ type: "call", text: "" }); }, [id]);
  // Load, and load again whenever this family changes anywhere on the page
  // (a row button, the board, the Book tour dialog, or this panel).
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load, refreshKey]);

  const e = data?.enquiry;
  const can = meta.can;
  const open = e && OPEN_FLOW.includes(e.stage);

  async function run(key, fn, okText) {
    setBusy(key);
    try {
      const saved = await fn();
      if (saved) onChanged(saved);
      if (saved && okText) toast(okText, "success");
    } catch (err) { toast(enquiryError(err), "error"); }
    finally { setBusy(""); }
  }

  const logEntry = () => run("log", async () => {
    const r = await enquiryService.log(e.id, { type: entry.type, text: entry.text });
    setEntry(x => ({ ...x, text: "" }));
    return r.enquiry;
  }, "Saved.");

  const setFollowUp = date => run("follow", () => enquiryService.update(e.id, { nextFollowUpAt: date }), date ? `Call back ${dayText(date, today)}.` : "Call-back date cleared.");
  const moveTo = stage => run("move", () => onMove(e, stage));
  const reopen = () => run("reopen", () => enquiryService.reopen(e.id), "Reopened.");

  function doNext(action) {
    if (action.kind === "call") {
      setEntry(x => ({ ...x, type: "call" }));
      logRef.current?.focus();
      return;
    }
    onAct(e, action);
  }

  const step = e ? nextStep(e, today) : null;
  const action = step?.action && (step.action.kind === "admit" ? can.approve : can.edit) ? step.action : null;
  const at = e ? (e.stage === "admitted" ? OPEN_FLOW.length : OPEN_FLOW.indexOf(e.stage)) : -1;
  const wa = e ? whatsappLink(e.phone) : "";
  const menuItems = e ? [
    can.edit && e.stage !== "admitted" && { key: "edit", icon: Pencil, label: "Edit details", run: () => onEdit(e) },
    can.approve && open && { key: "lost", icon: XCircle, label: "Mark lost", bad: true, run: () => onLose(e, load) },
    can.approve && e.stage === "lost" && { key: "reopen", icon: RotateCcw, label: "Reopen", run: reopen },
  ].filter(Boolean) : [];

  return (
    <Drawer isOpen={!!id} onClose={onClose} width={600} title={e ? e.childName : "Family"}>
      {error && <div className="ad-error">{error} <button type="button" className="ad-link" onClick={load}>Try again</button></div>}
      {!e && !error && <p className="ad-soft">Loading…</p>}
      {e && (
        <div className="ad-panel">
          <div className="ad-panel-top">
            <small>
              {[e.classSought || "Programme not decided", ageText(e.childDob, today), e.startMonth && `wants to start ${fmtMonth(e.startMonth)}`].filter(Boolean).join(" · ")}
            </small>
            {menuItems.length > 0 && (
              <div className="ad-menu">
                <button type="button" className="ad-btn ad-btn--sm" aria-label="More" aria-expanded={menu} onClick={() => setMenu(m => !m)}><MoreHorizontal size={16} /></button>
                {menu && (
                  <div className="ad-menu-list" role="menu" onMouseLeave={() => setMenu(false)}>
                    {menuItems.map(m => (
                      <button key={m.key} type="button" role="menuitem" className={m.bad ? "bad" : ""} onClick={() => { setMenu(false); m.run(); }}>
                        <m.icon size={15} /> {m.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="ad-card ad-pp">
            <Face name={e.parentName || e.childName} size={36} />
            <div className="g">
              <b>{e.parentName}{e.relation ? ` · ${e.relation}` : ""}</b>
              <small>{[e.phone, e.locality].filter(Boolean).join(" · ")}</small>
            </div>
            {e.phone && <a className="ad-btn ad-btn--sm" href={`tel:${e.phone.replace(/\s/g, "")}`}><Phone size={14} /> Call</a>}
            {wa && <a className="ad-btn ad-btn--sm" href={wa} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>}
            {e.email && <a className="ad-btn ad-btn--sm" href={`mailto:${e.email}`} aria-label={`Email ${e.parentName}`}><Mail size={14} /></a>}
          </div>

          {e.stage === "lost" ? (
            <div className="ad-closed">
              <b>Lost · {labelOf(meta.lostReasons, e.lostReason) || "no reason given"}</b>
              {e.lostNote && <span> — {e.lostNote}</span>}
              <div className="ad-soft">Closed {dayText(e.lostAt, today)}. Reopen it from the ⋯ menu if they come back.</div>
            </div>
          ) : (
            <ol className="ad-steps" aria-label="Stages">
              {[...OPEN_FLOW, "admitted"].map((s, i) => {
                const cls = i < at ? "done" : i === at ? "now" : "";
                const label = labelOf(meta.stages, s);
                const movable = can.edit && open && s !== "admitted" && s !== e.stage && busy !== "move";
                const inner = <><i>{i < at ? "✓" : s === "admitted" ? "" : i + 1}</i>{label}</>;
                return (
                  <li key={s} className={cls}>
                    {movable
                      ? <button type="button" onClick={() => (s === "tour_booked" ? onAct(e, { kind: "tour" }) : moveTo(s))} title={`Move to ${label}`}>{inner}</button>
                      : <span className="st">{inner}</span>}
                  </li>
                );
              })}
            </ol>
          )}

          {e.stage === "admitted" && (
            <div className="ad-closed"><b>Admitted {dayText(e.admittedAt, today)}</b>{e.studentId && <span> · Student {e.studentId}</span>}</div>
          )}

          {open && can.edit && (
            <div className="ad-nextbox">
              <div className="top">
                <div className="g">
                  <small className={`ad-${step.tone === "calm" ? "calm" : step.tone}`}>
                    Next{step.tone === "late" ? (e.stage === "tour_booked" ? " · tour date passed" : ` · ${step.sub.replace(/^Call was /, "")}`) : step.tone === "due" ? " · today" : ""}
                  </small>
                  <b>{nextHeadline(e, step)}</b>
                </div>
                {action && (
                  <button type="button" className="ad-btn ad-btn--main" disabled={!!busy} onClick={() => doNext(action)}>
                    {action.kind === "call" ? "Log the call" : action.label}
                  </button>
                )}
              </div>
              <label className="ad-later">
                {e.stage === "tour_booked" ? "Tour date" : "Not yet? Call again on"}
                <input type="date" value={e.nextFollowUpAt} min={today} disabled={busy === "follow"}
                  onChange={ev => setFollowUp(ev.target.value)} />
                {!e.nextFollowUpAt && <button type="button" className="ad-link" onClick={() => setFollowUp(addDays(today, 1))}>Tomorrow</button>}
              </label>
            </div>
          )}

          <dl className="ad-card ad-facts">
            <div><dt>Source</dt><dd>{labelOf(meta.sources, e.source)}{e.referredBy ? ` (${e.referredBy})` : ""}</dd></div>
            <div><dt>Assigned</dt><dd>{e.assignedTo?.name || "Nobody"}</dd></div>
            <div><dt>Enquired</dt><dd>{fmtDate(e.createdAt)}</dd></div>
            {e.childDob && <div><dt>Born</dt><dd>{fmtDate(e.childDob)}</dd></div>}
            {e.email && <div className="wide"><dt>Email</dt><dd>{e.email}</dd></div>}
            {data.activity.find(a => a.type === "created")?.text && (
              <div className="wide"><dt>Asked about</dt><dd>{data.activity.find(a => a.type === "created").text}</dd></div>
            )}
          </dl>

          {can.edit && e.stage !== "admitted" && (
            <>
              <div className="ad-log">
                <select aria-label="What happened" value={entry.type} onChange={ev => setEntry(x => ({ ...x, type: ev.target.value }))}>
                  <option value="call">📞 Call</option>
                  <option value="note">📝 Note</option>
                  <option value="tour">🏫 Visit</option>
                </select>
                <textarea ref={logRef} rows={1} maxLength={2000} aria-label="What happened" placeholder={PLACEHOLDER[entry.type]}
                  value={entry.text} onChange={ev => setEntry(x => ({ ...x, text: ev.target.value }))} />
                <button type="button" className="ad-btn" disabled={!entry.text.trim() || busy === "log"} onClick={logEntry}>Save</button>
              </div>
              {entry.type === "call" && e.stage === "new" && <p className="ad-log-hint">Saving a call moves them to Contacted.</p>}
            </>
          )}

          <h4 className="ad-h4">History</h4>
          <ol className="ad-hist">
            {data.activity.map(a => {
              const Icon = ICON[a.type] || MessageSquare;
              const headline = a.type === "stage_change"
                ? `${labelOf(meta.stages, a.fromStage)} → ${labelOf(meta.stages, a.toStage)}`
                : a.type === "created" ? "Enquiry saved" : ACTIVITY_LABEL[a.type] || a.type;
              return (
                <li key={a.id}>
                  <span className="ic"><Icon size={14} aria-hidden="true" /></span>
                  <div>
                    <b>{headline}</b>
                    {a.text && a.type !== "created" && <p>{a.text}</p>}
                    <small>{fmtDate(a.at)}{a.byName ? ` · ${a.byName}` : ""}</small>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </Drawer>
  );
}

/** The Next box headline: the step, said to the person at the desk. */
function nextHeadline(e, step) {
  const who = (e.parentName || "the parent").split(" ")[0];
  switch (e.stage) {
    case "new": return `Call ${who} for the first time`;
    case "contacted": return `Book a school tour with ${who}`;
    case "tour_booked": return step.tone === "late" ? `Did ${who} come for the tour ${dayText(e.nextFollowUpAt)}?` : step.title;
    case "toured": return `Give ${who} the admission form`;
    case "form_given": return `Admit ${e.childName.split(" ")[0]}`;
    default: return step.title;
  }
}
