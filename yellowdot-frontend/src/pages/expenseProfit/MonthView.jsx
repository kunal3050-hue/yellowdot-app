/**
 * MonthView.jsx — one month: the sum, the expenses, and where it went.
 *
 * Until payroll has been run the server counts salaries as ₹0, so the last
 * figure is called "so far" and is never painted green: it is not a profit yet.
 *
 * Approvers (expense_profit.approve) get Approve / Reject on the row. Everyone
 * else can change only their own expenses that are not yet approved; the API
 * enforces the same rules.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Paperclip, Plus, Search } from "lucide-react";
import { Button, Input, Modal, useToast } from "../../components/ui";
import { useAuth } from "../../contexts/AuthContext";
import { schoolToday } from "../../utils/schoolDate";
import expenseService, { expenseError } from "../../services/expenseService";
import { ErrorLine } from "../reportCenter/reportKit";
import { fmtDate, inr, num, pct } from "../reportCenter/reportUtils";
import { MoreMenu } from "../staff/overview/ListParts";
import "../staff/overview/staffOverview.css";
import { dateIn, longMonth, matches, monthName, regularBills, shiftMonth, shortMonth, viewsOf, waitingTotal } from "./expenseView";

const FEE_MODE = { cash: "Cash", upi: "UPI", bank: "Bank transfer", card: "Card", cheque: "Cheque", online: "Online" };
const money = v => (v < 0 ? `−\u2060${inr(-v)}` : inr(v));
const plural = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

export default function MonthView({ month, meta, refreshKey, isThisMonth, onAdd, onEdit, onMonth, onChanged }) {
  const { show: toast } = useToast();
  const [data, setData] = useState(null);           // { rows, profit, last, lastProfit }
  const [error, setError] = useState("");
  const [view, setView] = useState("all");
  const [query, setQuery] = useState("");
  const [rejecting, setRejecting] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busyId, setBusyId] = useState("");
  const request = useRef(0);

  const can = meta.can || {};
  const modeLabel = Object.fromEntries(meta.paymentModes.map(m => [m.id, m.label]));
  const prev = shiftMonth(month, -1);

  const load = useCallback(async () => {
    const mine = ++request.current;
    setError("");
    try {
      const [rows, profit, last, lastProfit] = await Promise.all([
        expenseService.list({ month }), expenseService.profit(month),
        expenseService.list({ month: prev }), expenseService.profit(prev),
      ]);
      if (mine === request.current) setData({ rows, profit, last, lastProfit });
    } catch (e) {
      const why = await expenseError(e, "Could not load this month.");
      if (mine === request.current) setError(why);
    }
  }, [month, prev]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load, refreshKey]);

  async function act(id, fn, done) {
    setBusyId(id);
    try { await fn(); toast(done, "success"); onChanged(); }
    catch (e) { toast(await expenseError(e), "error"); }
    finally { setBusyId(""); }
  }

  if (!data) return error ? <ErrorLine error={error} onRetry={load} /> : <p className="ep-quiet">Loading…</p>;

  const { rows, profit, last, lastProfit } = data;
  const views = viewsOf(rows).filter(v => v.id === "all" || v.rows.length);
  const current = views.find(v => v.id === view) || views[0];
  const shown = current.rows.filter(r => matches(r, query));
  const bills = can.create && (isThisMonth || !rows.length) ? regularBills(last, rows) : [];
  const mayChange = r => can.approve || (r.createdBy === meta.me && r.status !== "approved");
  const repeat = r => onAdd({
    date: dateIn(month, schoolToday(), Number(r.date.slice(8, 10))),
    amount: String(r.amount), paidTo: r.paidTo, category: r.category, paymentMode: r.paymentMode,
  });

  const row = r => (
    <li key={r.id} className={`ep-row ${r.status === "pending" ? "ep-row--wait" : ""}`}>
      <div className="ep-day"><b>{Number(r.date.slice(8, 10))}</b><span>{shortMonth(month)}</span></div>
      <div className="ep-who">
        <b>{r.paidTo || r.categoryLabel}</b>
        <span>
          {[r.paidTo && r.categoryLabel, modeLabel[r.paymentMode] || r.paymentMode, r.status === "pending" && r.createdByName && `added by ${r.createdByName}`, r.note].filter(Boolean).join(" · ")}
        </span>
        {r.status === "rejected" && r.rejectReason && <span className="ep-why">Rejected: {r.rejectReason}</span>}
      </div>
      <div className="ep-receipt">
        {r.receipt ? (
          <button type="button" title={r.receipt.fileName}
            onClick={() => expenseService.openReceipt(r.id).catch(async e => toast(await expenseError(e, "Could not open the receipt."), "error"))}>
            <Paperclip size={13} aria-hidden /> Receipt
          </button>
        ) : r.status !== "rejected" && (can.edit && mayChange(r)
          ? <button type="button" className="ep-warn" title="Add a receipt" onClick={() => onEdit(r)}>No receipt</button>
          : <span className="ep-warn">No receipt</span>)}
      </div>
      <div className="ep-amount">{inr(r.amount)}</div>
      <div className="ep-state">
        {r.status === "pending" && can.approve && (
          <>
            <Button size="sm" variant="outline" disabled={busyId === r.id} onClick={() => setRejecting(r)}>Reject</Button>
            <Button size="sm" variant="primary" disabled={busyId === r.id} onClick={() => act(r.id, () => expenseService.approve(r.id), "Expense approved.")}>Approve</Button>
          </>
        )}
        {r.status === "pending" && !can.approve && <span className="ep-pill ep-pill--wait">Waiting for approval</span>}
        {r.status === "approved" && <span>Approved</span>}
        {r.status === "rejected" && <span className="ep-pill ep-pill--no">Rejected</span>}
      </div>
      <MoreMenu name={r.paidTo || r.categoryLabel} items={[
        can.edit && mayChange(r) && ["Edit", () => onEdit(r)],
        can.delete && mayChange(r) && ["Delete", () => setDeleting(r)],
      ].filter(Boolean)} />
    </li>
  );

  return (
    <>
      <ErrorLine error={error} onRetry={load} />
      <Sum profit={profit} waiting={waitingTotal(rows)} canApprove={can.approve} />

      <div className="ep-cols">
        <section aria-label={`Expenses in ${longMonth(month)}`}>
          {rows.length > 0 && (
            <>
              <div className="ep-views">
                <div className="ep-views__tabs" role="group" aria-label="Show">
                  {views.map(v => (
                    <button key={v.id} type="button" aria-pressed={v.id === current.id} onClick={() => setView(v.id)}>
                      {v.label} <b className={v.warn ? "ep-warn" : ""}>{v.rows.length}</b>
                    </button>
                  ))}
                </div>
                <label className="ep-search">
                  <Search size={15} aria-hidden />
                  <input type="search" placeholder="Search" aria-label="Search expenses" value={query} onChange={e => setQuery(e.target.value)} />
                </label>
              </div>
              {shown.length ? <ul className="ep-list">{shown.map(row)}</ul> : <p className="ep-quiet">Nothing here matches that search.</p>}
            </>
          )}

          {!rows.length && (
            <div className="ep-start">
              <h2>Nothing added for {monthName(month)} yet</h2>
              <p>
                {bills.length
                  ? `You paid these in ${monthName(prev)}. Add the ones you have paid again. You can change the amount first.`
                  : "Rent, electricity, snacks, repairs: add what the school pays for. Salaries come from Payroll, so leave those out."}
              </p>
            </div>
          )}
          {rows.length > 0 && bills.length > 0 && (
            <div className="ep-start ep-start--more">
              <h2>Paid in {monthName(prev)}, not added yet</h2>
            </div>
          )}
          {bills.length > 0 && (
            <ul className="ep-list">
              {bills.map(r => (
                <li key={r.id} className="ep-row ep-row--bill">
                  <div className="ep-who">
                    <b>{r.paidTo || r.categoryLabel}</b>
                    <span>{[r.paidTo && r.categoryLabel, modeLabel[r.paymentMode]].filter(Boolean).join(" · ")}</span>
                  </div>
                  <div className="ep-amount">{inr(r.amount)}</div>
                  <Button size="sm" variant="outline" onClick={() => repeat(r)}>Add for {monthName(month)}</Button>
                </li>
              ))}
            </ul>
          )}
          {!rows.length && can.create && (
            <Button className="ep-other" variant="outline" leftIcon={<Plus size={15} aria-hidden />} onClick={() => onAdd({ date: dateIn(month, schoolToday(), 31) })}>
              {bills.length ? "Add something else" : "Add an expense"}
            </Button>
          )}
        </section>

        <aside>
          {profit.expensesByCategory.length > 0 && (
            <Box title="Where it went" total={inr(profit.expenses)}>
              {profit.expensesByCategory.map(c => (
                <div key={c.category} className="ep-line ep-line--bar">
                  <span>{c.label}</span><b>{inr(c.total)}</b>
                  <i aria-hidden="true"><i style={{ width: `${(c.total / profit.expensesByCategory[0].total) * 100}%` }} /></i>
                </div>
              ))}
            </Box>
          )}
          {profit.incomeByMode.length > 0 && (
            <Box title="How fees came in" total={inr(profit.feesCollected)}>
              {profit.incomeByMode.map(m => (
                <div key={m.mode} className="ep-line"><span>{FEE_MODE[m.mode] || m.mode} <small>· {num(m.count)}</small></span><b>{inr(m.total)}</b></div>
              ))}
            </Box>
          )}
          {!rows.length && (lastProfit.income !== 0 || lastProfit.costs !== 0) && (
            <Box title="The month before" total={longMonth(prev)}>
              <div className="ep-line"><span>Fees received</span><b>{money(lastProfit.income)}</b></div>
              <div className="ep-line"><span>Expenses</span><b>{inr(lastProfit.expenses)}</b></div>
              <div className="ep-line"><span>Salaries</span><b>{lastProfit.payrollRuns.length ? inr(lastProfit.payroll) : "Not run"}</b></div>
              <div className="ep-line ep-line--total"><span>Left over{lastProfit.payrollRuns.length ? "" : " before salaries"}</span><b>{money(lastProfit.profit)}</b></div>
            </Box>
          )}
          {isThisMonth && can.approve && lastProfit.pendingExpenses.count > 0 && (
            <div className="ep-nudge">
              <b>{plural(lastProfit.pendingExpenses.count, `${monthName(prev)} expense`)} {lastProfit.pendingExpenses.count === 1 ? "is" : "are"} waiting</b>
              <span>{inr(lastProfit.pendingExpenses.total)} is not counted until you approve it</span>
              <Button size="sm" variant="outline" onClick={() => onMonth(prev)}>Review</Button>
            </div>
          )}
        </aside>
      </div>

      {rejecting && (
        <RejectDialog expense={rejecting} onClose={() => setRejecting(null)}
          onReject={reason => { const e = rejecting; setRejecting(null); act(e.id, () => expenseService.reject(e.id, reason), "Expense rejected."); }} />
      )}
      <Modal isOpen={!!deleting} onClose={() => setDeleting(null)} title="Delete this expense?"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" onClick={() => { const e = deleting; setDeleting(null); act(e.id, () => expenseService.remove(e.id), "Expense deleted."); }}>Delete</Button>
          </>
        )}>
        {deleting && <p style={{ margin: 0 }}>{deleting.categoryLabel}, {inr(deleting.amount)} on {fmtDate(deleting.date)}{deleting.paidTo ? ` to ${deleting.paidTo}` : ""}. {deleting.receipt ? "Its receipt is deleted too. " : ""}This cannot be undone.</p>}
      </Modal>
    </>
  );
}

/** Fees − expenses − salaries = left over, read as one line. */
function Sum({ profit, waiting, canApprove }) {
  const { can } = useAuth();
  const paid = profit.payrollRuns.length > 0;
  const pending = profit.pendingExpenses.count;
  const ifAll = `${money(Math.round((profit.profit - waiting) * 100) / 100)} if ${canApprove ? "you approve " : ""}the ${num(pending)} waiting${canApprove ? "" : pending === 1 ? " is approved" : " are approved"}`;
  // Already below zero is a loss even before salaries; above zero is not a profit until they are in.
  const tone = profit.profit < 0 ? "ep-fig--down" : paid && profit.profit > 0 ? "ep-fig--up" : "";
  return (
    <section className="ep-sum" aria-label="The month's sum">
      <Fig label="Fees received" value={money(profit.income)}
        note={profit.refunds > 0 ? `${inr(profit.feesCollected)} collected, ${inr(profit.refunds)} refunded` : profit.paymentsCount ? plural(profit.paymentsCount, "payment") : "No payments yet"} />
      <span className="ep-op" aria-label="minus">−</span>
      <Fig label="Expenses" value={inr(profit.expenses)}
        note={profit.expensesCount ? `${num(profit.expensesCount)} approved` : pending ? "None approved yet" : "None added yet"} />
      <span className="ep-op" aria-label="minus">−</span>
      <Fig label="Salaries" value={paid ? inr(profit.payroll) : <em>Not run yet</em>}
        note={paid ? "From Payroll, before deductions" : can("staff-payroll") ? <Link to="/staff/payroll">Open Payroll</Link> : "Counted once Payroll is run"} />
      <span className="ep-op" aria-label="equals">=</span>
      <Fig big tone={tone} label={paid ? "Left over" : "Left over so far"} value={money(profit.profit)}
        note={(
          <>
            <span>{!paid ? "Salaries are still to come off this" : profit.margin === null ? "No fees this month" : `${pct(profit.margin).replace("-", "−")} of fees`}</span>
            {pending > 0 && <span>{ifAll}</span>}
          </>
        )} />
    </section>
  );
}

function Fig({ label, value, note, big, tone = "" }) {
  return <div className={`ep-fig ${big ? "ep-fig--big" : ""} ${tone}`}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>;
}

function Box({ title, total, children }) {
  return <section className="ep-box"><h2>{title}<span>{total}</span></h2>{children}</section>;
}

function RejectDialog({ expense, onClose, onReject }) {
  const [reason, setReason] = useState("");
  return (
    <Modal isOpen onClose={onClose} title="Reject this expense"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={!reason.trim()} onClick={() => onReject(reason.trim())}>Reject</Button>
        </>
      )}>
      <p style={{ marginTop: 0 }}>{expense.categoryLabel}, {inr(expense.amount)} added by {expense.createdByName || "staff"}. They will see your reason and can correct it and send it again.</p>
      <Input label="Reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={300} autoFocus placeholder="For example: no bill attached" />
    </Modal>
  );
}
