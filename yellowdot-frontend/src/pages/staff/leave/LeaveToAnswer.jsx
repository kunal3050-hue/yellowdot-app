/** LeaveToAnswer.jsx — leave requests waiting for a yes or no, with what each person has left. */
import { useCallback, useEffect, useState } from "react";
import leaveService from "../../../services/leaveService";
import { setSectionCount } from "../../../components/sectionFrame";
import { sayNo } from "./sayNo";
import { dateRange, errorText, firstName, plural } from "../overview/overviewFormat";

const short = name => String(name || "").replace(/ leave$/i, "").toLowerCase();

export default function LeaveToAnswer({ show, onAnswered }) {
  const [requests, setRequests] = useState(null);
  const [leftOf, setLeftOf] = useState({});     // "staffId|leaveTypeId|year" → days left
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    try {
      const list = (await leaveService.listRequests({ status: "pending" })).requests.sort((a, b) => a.fromDate.localeCompare(b.fromDate));
      setRequests(list); setError("");
      setSectionCount("leave", list.length);
      const wanted = [...new Set(list.map(r => `${r.staffId}|${r.fromDate.slice(0, 4)}`))];
      const found = await Promise.all(wanted.map(async k => {
        const [staffId, year] = k.split("|");
        const { balances } = await leaveService.balancesForStaff(staffId, year).catch(() => ({ balances: [] }));
        return balances.map(b => [`${staffId}|${b.leaveTypeId}|${year}`, b.remaining]);
      }));
      setLeftOf(Object.fromEntries(found.flat()));
    } catch (e) { setError(errorText(e, "Could not load leave requests.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const answer = async (r, yes) => {
    setBusyId(r.requestId);
    try {
      if (yes) await leaveService.approve(r.requestId, "");
      else if (!(await sayNo(r))) return;
      show(`${firstName(r.displayName)}’s leave is ${yes ? "approved" : "turned down"}. They will be told.`);
      onAnswered?.();
    } catch (e) { show(errorText(e), { bad: true }); }
    finally { setBusyId(""); load(); }
  };

  return (
    <section className="so-card so-box" aria-label="Leave to answer">
      <h2>Leave to answer {requests?.length > 0 && <span>{requests.length}</span>}</h2>
      {error && <p className="so-failed" role="alert">{error} <button type="button" className="so-link" onClick={load}>Try again</button></p>}
      {!requests && !error && <p className="so-soft">Loading…</p>}
      {requests?.length === 0 && <p className="so-soft">Nothing waiting.</p>}
      {(requests || []).map(r => {
        const left = leftOf[`${r.staffId}|${r.leaveTypeId}|${r.fromDate.slice(0, 4)}`];
        return (
          <div className="so-line so-line--tall" key={r.requestId}>
            <div>
              <b>{r.displayName}</b>
              <span className="so-soft">{dateRange(r.fromDate, r.toDate)} · {plural(r.days, "day", "days")} {short(r.leaveName)}</span>
              {left !== undefined && <span className="so-soft">{left} {short(r.leaveName)} {left === 1 ? "day" : "days"} left</span>}
              {r.reason && <span className="so-soft">“{r.reason}”</span>}
              <div className="so-answers">
                <button type="button" className="so-btn so-btn--sm so-btn--y" disabled={!!busyId} aria-label={`Approve ${r.displayName}`} onClick={() => answer(r, true)}>Approve</button>
                <button type="button" className="so-btn so-btn--sm" disabled={!!busyId} aria-label={`Say no to ${r.displayName}`} onClick={() => answer(r, false)}>Say no</button>
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
