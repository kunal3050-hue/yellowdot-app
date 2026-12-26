/**
 * RefundsTab.jsx — money paid back to families.
 *
 * A refund is raised against one payment and can never exceed what that
 * payment brought in. An owner or admin approves it, then records how the
 * money went back (cash, UPI with its UTR…). The bill itself is not changed;
 * paid refunds come off income in Expense & Profit.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Check, X, Banknote, Search } from "lucide-react";
import { Button, Badge, Modal, Input, Select, KpiRow, KpiCard, useToast } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import feeAdjustmentService, { feeAdjError, PAYOUT_LABELS } from "../../services/feeAdjustmentService";
import { ErrorLine } from "../reportCenter/reportKit";
import { muted, th, td, inr, num, fmtDate, fmtMonth, errorBox } from "../reportCenter/reportUtils";
import { Section } from "./kit";

const STATUS = {
  requested: { label: "Waiting for approval", variant: "warn" },
  approved:  { label: "Approved — to pay out", variant: "info" },
  paid:      { label: "Paid out",               variant: "success" },
  rejected:  { label: "Rejected",               variant: "danger" },
};

export default function RefundsTab({ meta }) {
  const { show: toast } = useToast();
  const can = meta.abilities || {};
  const [status, setStatus] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [raising, setRaising] = useState(false);
  const [rejecting, setRejecting] = useState(null);
  const [paying, setPaying] = useState(null);
  const [busyId, setBusyId] = useState("");
  const month = schoolToday().slice(0, 7);

  const load = useCallback(async () => {
    setError("");
    try { setData(await feeAdjustmentService.refunds({ month })); }
    catch (e) { setError(await feeAdjError(e, "Could not load refunds.")); }
  }, [month]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  async function approve(r) {
    setBusyId(r.refundId);
    try { await feeAdjustmentService.approveRefund(r.refundId); toast("Refund approved. Record the payout once the money is sent.", "success"); await load(); }
    catch (e) { toast(await feeAdjError(e), "error"); }
    finally { setBusyId(""); }
  }

  const rows = (data?.list || []).filter(r => !status || r.status === status);
  const s = data?.summary;

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
        <Select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)}
          options={[{ value: "", label: "Any status" }, ...meta.refundStatuses.map(x => ({ value: x, label: STATUS[x].label }))]} />
        <div style={{ flex: 1 }} />
        {can.create && <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setRaising(true)}>Raise a refund</Button>}
      </div>

      <ErrorLine error={error} onRetry={load} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Waiting for approval" value={s ? inr(s.requested.total) : "—"} loading={!s && !error} comparison={s ? `${num(s.requested.count)} refunds` : undefined} />
        <KpiCard label="Approved, not yet paid" value={s ? inr(s.approved.total) : "—"} loading={!s && !error} comparison={s ? `${num(s.approved.count)} refunds` : undefined} />
        <KpiCard label={`Paid out in ${fmtMonth(month)}`} value={s ? inr(s.paidThisMonth.total) : "—"} loading={!s && !error} comparison={s ? "Taken off income in Expense & Profit" : undefined} />
      </KpiRow>

      <Section title="Refunds" pad={false}
        subtitle="Each refund returns money from one payment. The bill stays as it was; to change what a family owes, use a credit note in Billing.">
        {!data ? <p style={{ ...muted, padding: 14, margin: 0 }}>{error ? "" : "Loading…"}</p>
          : !rows.length ? <p style={{ ...muted, padding: 14, margin: 0 }}>{data.list.length ? "No refunds match this filter." : "No refunds yet."}</p>
            : (
              <div style={{ overflow: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                    <th style={th}>Raised</th><th style={th}>Child</th><th style={th}>From payment</th>
                    <th style={{ ...th, textAlign: "right" }}>Amount</th><th style={th}>Status</th>
                  </tr></thead>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.refundId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>
                          {fmtDate(r.requestedAt.slice(0, 10))}
                          <div style={muted}>by {r.requestedByName || "staff"}</div>
                        </td>
                        <td style={td}>
                          <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{r.studentName}</div>
                          <div style={muted}>{r.reason}</div>
                        </td>
                        <td style={td}>
                          <Link to={`/billing/receipts/${r.paymentId}`}>{r.receiptNumber}</Link>
                          <div style={muted}><Link to={`/billing/invoices/${r.invoiceId}`}>{r.invoiceNumber}</Link></div>
                        </td>
                        <td style={{ ...td, textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{inr(r.amount)}</td>
                        <td style={td}>
                          <Badge variant={STATUS[r.status].variant}>{STATUS[r.status].label}</Badge>
                          {r.status === "paid" && <div style={{ ...muted, marginTop: 4 }}>{PAYOUT_LABELS[r.payoutMode] || r.payoutMode} on {fmtDate(r.paidOutDate)}{r.payoutReference ? ` · ${r.payoutReference}` : ""}</div>}
                          {r.status === "rejected" && <div style={{ ...muted, marginTop: 4, color: "var(--yd-danger)" }}>{r.rejectReason}</div>}
                          {r.decidedByName && r.status !== "requested" && <div style={muted}>{r.status === "rejected" ? "Rejected" : "Approved"} by {r.decidedByName}</div>}
                          {can.approve && (r.status === "requested" || r.status === "approved") && (
                            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                              {r.status === "requested" && (
                                <Button size="xs" variant="primary" leftIcon={<Check size={13} />} disabled={busyId === r.refundId} onClick={() => approve(r)}>Approve</Button>
                              )}
                              {r.status === "approved" && (
                                <Button size="xs" variant="primary" leftIcon={<Banknote size={13} />} onClick={() => setPaying(r)}>Record payout</Button>
                              )}
                              <Button size="xs" variant="outline" leftIcon={<X size={13} />} onClick={() => setRejecting(r)}>Reject</Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </Section>

      {raising && <RaiseRefund canApprove={can.approve} onClose={() => setRaising(false)}
        onDone={async (r) => { setRaising(false); toast(r.status === "approved" ? "Refund approved. Record the payout once the money is sent." : "Refund raised. An owner or admin needs to approve it.", "success"); await load(); }} />}
      {rejecting && <RejectRefund refund={rejecting} onClose={() => setRejecting(null)}
        onDone={async () => { setRejecting(null); toast("Refund rejected.", "success"); await load(); }} />}
      {paying && <PayRefund refund={paying} meta={meta} onClose={() => setPaying(null)}
        onDone={async () => { setPaying(null); toast("Payout recorded.", "success"); await load(); }} />}
    </div>
  );
}

/** Pick a payment, then the amount and reason. Also opened from a bill in Billing. */
export function RaiseRefund({ payment: fixedPayment = null, canApprove, onClose, onDone }) {
  const [q, setQ] = useState("");
  const [payments, setPayments] = useState(null);
  const [payment, setPayment] = useState(fixedPayment);
  const [room, setRoom] = useState(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (fixedPayment) return undefined;
    const t = setTimeout(() => {
      feeAdjustmentService.payments(q).then(setPayments).catch(async e => setError(await feeAdjError(e)));
    }, 250);
    return () => clearTimeout(t);
  }, [q, fixedPayment]);

  useEffect(() => {
    if (!payment) return;
    feeAdjustmentService.refundable(payment.paymentId).then(setRoom).catch(async e => setError(await feeAdjError(e)));
  }, [payment]);

  async function go() {
    setBusy(true);
    setError("");
    try { await onDone(await feeAdjustmentService.requestRefund({ paymentId: payment.paymentId, amount: Number(amount), reason: reason.trim() })); }
    catch (e) { setError(await feeAdjError(e, "Could not raise the refund.")); }
    finally { setBusy(false); }
  }

  return (
    <Modal isOpen onClose={onClose} title="Raise a refund"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          {payment && <Button variant="primary" disabled={busy || !(Number(amount) > 0) || !reason.trim() || (room && Number(amount) > room.available)} onClick={go}>
            {canApprove ? "Approve refund" : "Send for approval"}
          </Button>}
        </>
      )}>
      {error && <div style={{ ...errorBox, marginBottom: 12 }}>{error}</div>}
      {!payment ? (
        <>
          <Input label="Find the payment" leftIcon={<Search size={14} />} value={q} onChange={e => setQ(e.target.value)} autoFocus placeholder="Child's name, receipt or bill number" />
          <div style={{ maxHeight: 300, overflow: "auto", marginTop: 10 }}>
            {!payments ? <p style={muted}>Loading…</p> : !payments.length ? <p style={muted}>No payments found.</p> : payments.map(p => (
              <button key={p.paymentId} type="button" onClick={() => { setRoom(null); setPayment(p); setAmount(""); }}
                style={{ display: "flex", width: "100%", gap: 10, padding: "8px 10px", border: "1px solid var(--yd-border)", borderRadius: 8, background: "transparent", marginBottom: 6, cursor: "pointer", textAlign: "left" }}>
                <span style={{ flex: 1 }}>
                  <strong>{p.studentName}</strong>
                  <span style={{ ...muted, display: "block" }}>{p.receiptNumber} · {fmtDate(p.paymentDate)} · {PAYOUT_LABELS[p.paymentMode] || p.paymentMode}</span>
                </span>
                <span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{inr(p.amount)}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ padding: "10px 12px", background: "var(--yd-surface-muted, #f7f7f5)", borderRadius: 8 }}>
            <strong>{payment.studentName}</strong> — {payment.receiptNumber}, {inr(payment.amount)} on {fmtDate(payment.paymentDate)}
            {!fixedPayment && <Button size="xs" variant="ghost" onClick={() => setPayment(null)} style={{ marginLeft: 8 }}>Change</Button>}
            <div style={muted}>{room ? (room.alreadyRefunded > 0 ? `${inr(room.alreadyRefunded)} already refunded or waiting. ` : "") + `Up to ${inr(room.available)} can be refunded.` : "Checking…"}</div>
          </div>
          <Input label="Amount to refund (₹)" type="number" min={0} value={amount} onChange={e => setAmount(e.target.value)} autoFocus />
          <Input label="Reason" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} placeholder="For example: child withdrawn mid-month" />
          {!canApprove && <p style={{ ...muted, margin: 0 }}>An owner or admin approves the refund before it is paid out.</p>}
        </div>
      )}
    </Modal>
  );
}

function RejectRefund({ refund, onClose, onDone }) {
  const { show: toast } = useToast();
  const [reason, setReason] = useState("");
  return (
    <Modal isOpen onClose={onClose} title="Reject this refund"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={!reason.trim()} onClick={async () => {
            try { await feeAdjustmentService.rejectRefund(refund.refundId, reason.trim()); await onDone(); }
            catch (e) { toast(await feeAdjError(e), "error"); }
          }}>Reject</Button>
        </>
      )}>
      <p style={{ marginTop: 0 }}>{inr(refund.amount)} to {refund.studentName}, raised by {refund.requestedByName || "staff"}.</p>
      <Input label="Reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={300} autoFocus />
    </Modal>
  );
}

function PayRefund({ refund, meta, onClose, onDone }) {
  const [mode, setMode] = useState("bank_transfer");
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(schoolToday());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    setError("");
    try { await feeAdjustmentService.payRefund(refund.refundId, { payoutMode: mode, payoutReference: reference.trim(), paidOutDate: date }); await onDone(); }
    catch (e) { setError(await feeAdjError(e, "Could not record the payout.")); }
    finally { setBusy(false); }
  }
  return (
    <Modal isOpen onClose={onClose} title="Record the payout"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || (mode !== "cash" && !reference.trim())} onClick={go}>Mark {inr(refund.amount)} paid</Button>
        </>
      )}>
      {error && <div style={{ ...errorBox, marginBottom: 12 }}>{error}</div>}
      <p style={{ marginTop: 0 }}>Record this after the money has been sent to {refund.studentName}'s family.</p>
      <div style={{ display: "grid", gap: 12 }}>
        <Select label="Paid by" value={mode} onChange={e => setMode(e.target.value)}
          options={meta.payoutModes.map(m => ({ value: m, label: PAYOUT_LABELS[m] || m }))} />
        {mode !== "cash" && <Input label="Reference (UTR, cheque no.)" value={reference} maxLength={80} onChange={e => setReference(e.target.value)} />}
        <Input label="Date" type="date" value={date} max={schoolToday()} onChange={e => setDate(e.target.value)} />
      </div>
    </Modal>
  );
}
