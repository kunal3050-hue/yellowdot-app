/**
 * LeavePage.jsx — Attendance & Leave › Leave (/staff/leave)
 *
 * Approvers see everyone's requests and answer them; everyone else sees and
 * cancels their own. Below, the signed-in person's own days left. Joins the old
 * Leave overview and Requests pages (docs/staff-menu-merge).
 *
 * A notification links here with ?status= and ?focus=<requestId>.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import leaveService from "../../../services/leaveService";
import SectionHead from "../../../components/SectionHead";
import { setSectionCount } from "../../../components/sectionFrame";
import useCanRoute from "../../../hooks/useCanRoute";
import { ROUTES } from "../../../config/permissions";
import { DataTable, Button } from "../../../components/ui";
import { NoticeBar, Views } from "../overview/ListParts";
import { useNotice } from "../overview/useStaffDay";
import { dateRange, errorText, firstName, fullDate, plural } from "../overview/overviewFormat";
import { sayNo } from "./sayNo";
import "../overview/staffOverview.css";

export default function LeavePage() {
  const navigate = useNavigate();
  const approver = useCanRoute(ROUTES.STAFF_LEAVE_APPROVE);
  const [sp]     = useSearchParams();
  const focusId  = sp.get("focus");
  const start    = sp.get("status") || (approver ? "pending" : "all");
  const [requests, setRequests] = useState(null);
  const [mine, setMine]         = useState([]);
  const [error, setError]       = useState("");
  const [busyId, setBusyId]     = useState("");
  // A notification can arrive while this page is open, so a new address resets the view.
  const [view, setView]         = useState(start);
  const [seen, setSeen]         = useState(sp);
  if (seen !== sp) { setSeen(sp); setView(start); }

  const load = useCallback(async () => {
    try {
      const [r, b] = await Promise.all([leaveService.listRequests(), leaveService.myBalances().catch(() => ({ balances: [] }))]);
      setRequests(r.requests); setMine(b.balances || []); setError("");
      if (approver) setSectionCount("leave", r.requests.filter(x => x.status === "pending").length);
    } catch (e) { setError(errorText(e, "Could not load leave.")); }
  }, [approver]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load, focusId]);
  const { notice, show } = useNotice(load);

  const views = useMemo(() => {
    const of = status => (requests || []).filter(r => r.status === status);
    return [
      { id: "pending", label: approver ? "To answer" : "Waiting", list: of("pending"), warn: true },
      { id: "approved", label: "Approved", list: of("approved") },
      { id: "rejected", label: "Turned down", list: of("rejected") },
      { id: "cancelled", label: "Cancelled", list: of("cancelled") },
      { id: "all", label: "All requests", list: requests || [] },
    ];
  }, [requests, approver]);
  const current = views.find(v => v.id === view) || views[views.length - 1];
  const focus = (requests || []).find(r => r.requestId === focusId);

  const answer = async (r, call, words) => {
    setBusyId(r.requestId);
    try {
      if ((await call()) === false) return;
      show(`${approver ? `${firstName(r.displayName)}’s` : "Your"} leave is ${words}.`);
      await load();
    } catch (e) { show(errorText(e), { bad: true }); }
    finally { setBusyId(""); }
  };
  const approve = r => answer(r, async () => {
    const note = window.prompt(`Approve ${firstName(r.displayName)}’s leave? You can add a note.`, "");
    if (note === null) return false;
    return leaveService.approve(r.requestId, note.trim());
  }, "approved");
  const cancel = r => { if (window.confirm("Cancel this request?")) answer(r, () => leaveService.cancel(r.requestId), "cancelled"); };

  const columns = [
    ...(approver ? [{ key: "displayName", label: "Employee", sortable: true, filterable: true, width: 170, render: v => <strong>{v}</strong> }] : []),
    { key: "leaveName", label: "Leave", width: 140 },
    { key: "fromDate", label: "Dates", sortable: true, width: 190, render: (v, r) => dateRange(v, r.toDate) },
    { key: "days", label: "Days", width: 70 },
    { key: "reason", label: "Reason", width: 200, render: v => v || "—" },
    { key: "appliedAt", label: "Asked on", sortable: true, width: 130, render: v => fullDate(v) || "—" },
    { key: "status", label: "Status", type: "badge", sortable: true, width: 110 },
    { key: "approverName", label: "Answered by", width: 170, render: (v, r) => (v ? <>{v}{r.approverComment && <span className="so-soft">“{r.approverComment}”</span>}</> : "—") },
    {
      key: "actions", label: "", type: "actions", width: 220, hideable: false,
      actions: r => (r.status !== "pending" ? null : (
        <div style={{ display: "flex", gap: 4 }} onClick={e => e.stopPropagation()}>
          {approver && <Button size="xs" variant="primary" disabled={!!busyId} onClick={() => approve(r)}>Approve</Button>}
          {approver && <Button size="xs" variant="outline" disabled={!!busyId} onClick={() => answer(r, () => sayNo(r), "turned down")}>Say no</Button>}
          <Button size="xs" variant="ghost" disabled={!!busyId} onClick={() => cancel(r)}>Cancel</Button>
        </div>
      )),
    },
  ];

  return (
    <div className="so">
      <SectionHead sub={requests ? plural(views[0].list.length, "request waiting", "requests waiting") : ""}>
        <button type="button" className="so-btn" onClick={() => navigate("/staff/leave/apply")}>Apply for leave</button>
      </SectionHead>
      {error && <div className="so-error" role="alert">{error}<button type="button" className="so-btn so-btn--sm" onClick={load}>Try again</button></div>}
      {focus && (
        <div className="so-focus">{approver ? focus.displayName : "Your request"}: {focus.leaveName}, {dateRange(focus.fromDate, focus.toDate)} · {focus.status === "pending" ? "waiting for an answer" : focus.status === "rejected" ? "turned down" : focus.status}</div>
      )}
      <Views views={views} current={current.id} onPick={setView} />
      <DataTable tableId="leave-requests" columns={columns} data={current.list} loading={!requests && !error} entityLabel="requests"
        searchPlaceholder={approver ? "Search employee…" : "Search…"} empty={{ title: current.id === "pending" ? "Nothing is waiting for an answer" : "No requests here" }} />

      {mine.length > 0 && (
        <section className="so-mine" aria-label="My leave left">
          <h2>My leave left in {mine[0].year}</h2>
          <div className="so-views">
            {mine.map(b => (
              <div className="so-view so-view--plain" key={b.balanceId}>
                <b>{b.remaining}</b><span>{b.leaveName}</span>
                <span className="so-soft">of {b.entitled + b.carriedForward} · {b.used} used{b.pending ? ` · ${b.pending} waiting` : ""}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <NoticeBar notice={notice} />
    </div>
  );
}
