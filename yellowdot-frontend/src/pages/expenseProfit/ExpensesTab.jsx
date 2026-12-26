/**
 * ExpensesTab.jsx — the month's expenses: totals, what is waiting for
 * approval, and every expense with its receipt.
 *
 * Approvers (expense_profit.approve) see Approve / Reject on pending rows,
 * and their own new expenses are approved on save. Everyone else can change
 * only their own expenses that are not yet approved; the API enforces the
 * same rules, so the buttons here only save a wasted click.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Download, Paperclip, Check, X, Pencil, Trash2 } from "lucide-react";
import { Button, Badge, Modal, Input, Select, KpiRow, KpiCard, useToast } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import expenseService, { expenseError } from "../../services/expenseService";
import { ErrorLine, MonthPicker } from "../reportCenter/reportKit";
import { card, muted, th, td, inr, num, fmtDate, fmtMonth } from "../reportCenter/reportUtils";
import ExpenseForm from "./ExpenseForm";

const STATUS = {
  pending:  { label: "Waiting for approval", variant: "warn" },
  approved: { label: "Approved",             variant: "success" },
  rejected: { label: "Rejected",             variant: "danger" },
};

export default function ExpensesTab({ meta }) {
  const { show: toast } = useToast();
  const [month, setMonth] = useState(schoolToday().slice(0, 7));
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [rows, setRows] = useState(null);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null);      // null | "new" | expense
  const [rejecting, setRejecting] = useState(null);  // expense
  const [deleting, setDeleting] = useState(null);    // expense
  const [busyId, setBusyId] = useState("");

  const can = meta.can || {};
  const modeLabel = useMemo(() => Object.fromEntries(meta.paymentModes.map(m => [m.id, m.label])), [meta]);

  const load = useCallback(async () => {
    setError("");
    try {
      const [list, sum] = await Promise.all([expenseService.list({ month }), expenseService.summary(month)]);
      setRows(list);
      setSummary(sum);
    } catch (e) {
      setError(await expenseError(e, "Could not load expenses."));
    }
  }, [month]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const shown = (rows || []).filter(r => (!category || r.category === category) && (!status || r.status === status));
  const mayChange = r => can.approve || (r.createdBy === meta.me && r.status !== "approved");

  async function act(id, fn, done) {
    setBusyId(id);
    try { await fn(); toast(done, "success"); await load(); }
    catch (e) { toast(await expenseError(e), "error"); }
    finally { setBusyId(""); }
  }

  async function onSaved(saved, wasNew) {
    setEditing(null);
    if (saved.month && saved.month !== month) setMonth(saved.month);
    else await load();
    toast(wasNew ? (saved.status === "approved" ? "Expense added." : "Expense added. It will count once an owner or admin approves it.") : "Expense saved.", "success");
  }

  async function onDownload() {
    try { await expenseService.downloadExpenses(month); }
    catch (e) { toast(await expenseError(e, "Could not download the file."), "error"); }
  }

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <MonthPicker value={month} onChange={setMonth} />
        <Select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)} options={[{ value: "", label: "All categories" }, ...meta.categories.map(c => ({ value: c.id, label: c.label }))]} />
        <Select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} options={[{ value: "", label: "Any status" }, ...meta.statuses.map(s => ({ value: s, label: STATUS[s].label }))]} />
        <div style={{ flex: 1 }} />
        {can.export && <Button variant="outline" leftIcon={<Download size={14} />} onClick={onDownload} disabled={!rows?.length}>Download CSV</Button>}
        {can.create && <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setEditing("new")}>Add expense</Button>}
      </div>

      <ErrorLine error={error} onRetry={load} />

      <KpiRow maxWidth={1100}>
        <KpiCard label={`Approved in ${fmtMonth(month)}`} value={summary ? inr(summary.approvedTotal) : "—"} loading={!summary && !error}
          comparison={summary ? `${num(summary.approvedCount)} expenses` : undefined} />
        <KpiCard label="Waiting for approval" value={summary ? inr(summary.pendingTotal) : "—"} loading={!summary && !error}
          comparison={summary ? `${num(summary.pendingCount)} expenses, not counted yet` : undefined} />
        <KpiCard label="Biggest category" value={summary?.byCategory?.[0] ? summary.byCategory[0].label : "—"} loading={!summary && !error}
          comparison={summary?.byCategory?.[0] ? inr(summary.byCategory[0].total) : undefined} empty={summary && !summary.byCategory.length} />
      </KpiRow>

      <section style={{ ...card, margin: "16px 0" }}>
        <header style={{ padding: "12px 14px", borderBottom: "1px solid var(--yd-border)" }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 650, color: "var(--yd-charcoal)" }}>Expenses in {fmtMonth(month)}</h3>
          <p style={{ ...muted, margin: "2px 0 0" }}>Only approved expenses count towards totals and profit. Salaries come from Payroll, so they are not added here.</p>
        </header>
        {!rows ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>{error ? "" : "Loading…"}</p>
        ) : !shown.length ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>
            {rows.length ? "No expenses match these filters." : `No expenses recorded for ${fmtMonth(month)} yet.`}
          </p>
        ) : (
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                  <th style={th}>Date</th><th style={th}>Paid to</th>
                  <th style={{ ...th, textAlign: "right" }}>Amount</th>
                  <th style={th}>Status</th><th style={th} aria-label="Receipt" />
                  <th style={{ ...th, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(r => (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--yd-border)" }}>
                    <td style={td}>
                      <div style={{ whiteSpace: "nowrap", color: "var(--yd-charcoal)" }}>{fmtDate(r.date)}</div>
                      <div style={muted}>{r.categoryLabel}</div>
                    </td>
                    <td style={td}>
                      <div style={{ color: "var(--yd-charcoal)", fontWeight: 600 }}>{r.paidTo || "—"}</div>
                      {r.note && <div style={muted}>{r.note}</div>}
                      {r.status === "rejected" && r.rejectReason && <div style={{ ...muted, color: "var(--yd-danger)" }}>Rejected: {r.rejectReason}</div>}
                    </td>
                    <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                      <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{inr(r.amount)}</div>
                      <div style={muted}>{modeLabel[r.paymentMode] || r.paymentMode}</div>
                    </td>
                    <td style={td}>
                      <Badge variant={STATUS[r.status]?.variant || "neutral"}>{STATUS[r.status]?.label || r.status}</Badge>
                      {r.createdByName && <div style={{ ...muted, marginTop: 4 }}>by {r.createdByName}</div>}
                      {can.approve && r.status === "pending" && (
                        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                          <Button size="xs" variant="primary" leftIcon={<Check size={13} />} disabled={busyId === r.id}
                            onClick={() => act(r.id, () => expenseService.approve(r.id), "Expense approved.")}>Approve</Button>
                          <Button size="xs" variant="outline" leftIcon={<X size={13} />} disabled={busyId === r.id}
                            onClick={() => setRejecting(r)}>Reject</Button>
                        </div>
                      )}
                    </td>
                    <td style={td}>
                      {r.receipt && (
                        <Button size="xs" variant="ghost" leftIcon={<Paperclip size={13} />} title={r.receipt.fileName}
                          onClick={() => expenseService.openReceipt(r.id).catch(async e => toast(await expenseError(e, "Could not open the receipt."), "error"))}>
                          Receipt
                        </Button>
                      )}
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {can.edit && mayChange(r) && (
                        <Button size="xs" variant="ghost" aria-label="Edit" title="Edit" onClick={() => setEditing(r)}><Pencil size={14} /></Button>
                      )}
                      {can.delete && mayChange(r) && (
                        <Button size="xs" variant="ghost" aria-label="Delete" title="Delete" onClick={() => setDeleting(r)}><Trash2 size={14} /></Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {summary?.byCategory?.length > 0 && (
        <section style={{ ...card, marginBottom: 16 }}>
          <header style={{ padding: "12px 14px", borderBottom: "1px solid var(--yd-border)" }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 650, color: "var(--yd-charcoal)" }}>Approved by category</h3>
          </header>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <tbody>
              {summary.byCategory.map(c => (
                <tr key={c.category} style={{ borderTop: "1px solid var(--yd-border)" }}>
                  <td style={td}>{c.label}</td>
                  <td style={{ ...td, ...muted }}>{num(c.count)} {c.count === 1 ? "expense" : "expenses"}</td>
                  <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{inr(c.total)}</td>
                  <td style={{ ...td, width: "35%" }}>
                    <div style={{ height: 8, borderRadius: 4, background: "var(--yd-border)" }}>
                      <div style={{ height: 8, borderRadius: 4, background: "var(--yd-primary, #f5b301)", width: `${summary.approvedTotal ? (c.total / summary.approvedTotal) * 100 : 0}%` }} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {editing && (
        <ExpenseForm meta={meta} expense={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={onSaved} />
      )}

      {rejecting && (
        <RejectDialog expense={rejecting} onClose={() => setRejecting(null)}
          onReject={async reason => {
            const e = rejecting;
            setRejecting(null);
            await act(e.id, () => expenseService.reject(e.id, reason), "Expense rejected.");
          }} />
      )}

      <Modal isOpen={!!deleting} onClose={() => setDeleting(null)} title="Delete this expense?"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" onClick={async () => { const e = deleting; setDeleting(null); await act(e.id, () => expenseService.remove(e.id), "Expense deleted."); }}>Delete</Button>
          </>
        )}>
        {deleting && <p style={{ margin: 0 }}>{deleting.categoryLabel}, {inr(deleting.amount)} on {fmtDate(deleting.date)}{deleting.paidTo ? ` to ${deleting.paidTo}` : ""}. Its receipt is deleted too. This cannot be undone.</p>}
      </Modal>
    </div>
  );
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
