/**
 * OrdersTab.jsx — school store orders placed by parents on the phone.
 * The office marks an order paid (cash/UPI at the desk) and handed over;
 * handing over takes each item off the shelf. Nothing is charged online or
 * added to the fee bill.
 */
import { useCallback, useEffect, useState } from "react";
import { Check, PackageCheck, X, Undo2 } from "lucide-react";
import { Button, Badge, Modal, Input, Select, useToast } from "../../components/ui";
import inventoryService, { inventoryError } from "../../services/inventoryService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, th, td, inr } from "../reportCenter/reportUtils";

const STATUS = {
  placed:      { label: "Waiting",       variant: "warn" },
  handed_over: { label: "Handed over",   variant: "success" },
  cancelled:   { label: "Cancelled",     variant: "neutral" },
};
const when = iso => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

export default function OrdersTab({ meta, onChanged }) {
  const { show: toast } = useToast();
  const [status, setStatus] = useState("placed");
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [paying, setPaying] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const can = meta.can || {};

  const load = useCallback(async () => {
    setError("");
    try { setRows(await inventoryService.orders(status)); }
    catch (e) { setError(await inventoryError(e, "Could not load orders.")); }
  }, [status]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  async function act(id, fn, msg) {
    setBusyId(id);
    try { await fn(); toast(msg, "success"); await load(); onChanged?.(); }
    catch (e) { toast(await inventoryError(e), "error"); }
    finally { setBusyId(""); }
  }

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
        <Select aria-label="Status" value={status} onChange={e => { setRows(null); setStatus(e.target.value); }} options={[
          { value: "placed", label: "Waiting to be handed over" }, { value: "handed_over", label: "Handed over" },
          { value: "cancelled", label: "Cancelled" }, { value: "", label: "All orders" },
        ]} />
        <p style={{ ...muted, margin: 0 }}>Parents order on the app and pay at the office. Handing an order over takes the items out of stock.</p>
      </div>

      <ErrorLine error={error} onRetry={load} />

      <section style={{ ...card, marginBottom: 16 }}>
        {!rows ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>{error ? "" : "Loading…"}</p>
        ) : !rows.length ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>
            {status === "placed" ? "No orders waiting. Parents see items you mark \"Sell this in the school store\" in their app." : "No orders here."}
          </p>
        ) : (
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                  <th style={th}>Order</th><th style={th}>Child</th><th style={th}>Items</th>
                  <th style={{ ...th, textAlign: "right" }}>Total</th><th style={th}>Payment</th><th style={th}>Status</th>
                  <th style={{ ...th, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(o => (
                  <tr key={o.id} style={{ borderTop: "1px solid var(--yd-border)" }}>
                    <td style={td}>
                      <div style={{ fontWeight: 600, color: "var(--yd-charcoal)", whiteSpace: "nowrap" }}>#{o.number}</div>
                      <div style={muted}>{when(o.createdAt)}</div>
                    </td>
                    <td style={{ ...td, minWidth: 150 }}>
                      <div style={{ color: "var(--yd-charcoal)", fontWeight: 600 }}>{o.studentName || "—"}</div>
                      <div style={muted}>{[o.className, o.parentName, o.parentPhone].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td style={{ ...td, minWidth: 200 }}>
                      {o.lines.map(l => (
                        <div key={l.itemId}>{l.qty} × {l.name}{l.variantLabel ? ` (${l.variantLabel})` : ""}</div>
                      ))}
                      {o.parentNote && <div style={{ ...muted, fontStyle: "italic" }}>“{o.parentNote}”</div>}
                    </td>
                    <td style={{ ...td, textAlign: "right", fontWeight: 650, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{inr(o.total)}</td>
                    <td style={td}>
                      {o.paid
                        ? <><Badge variant="success">Paid · {o.paymentModeLabel}</Badge>{o.paidByName && <div style={{ ...muted, marginTop: 4 }}>by {o.paidByName}</div>}</>
                        : o.status === "cancelled" ? <span style={muted}>—</span> : <Badge variant="warn">Not paid</Badge>}
                    </td>
                    <td style={td}>
                      <Badge variant={STATUS[o.status]?.variant || "neutral"}>{STATUS[o.status]?.label || o.status}</Badge>
                      {o.status === "handed_over" && <div style={{ ...muted, marginTop: 4 }}>{when(o.handedOverAt)}{o.handedOverByName ? ` by ${o.handedOverByName}` : ""}</div>}
                      {o.status === "cancelled" && <div style={{ ...muted, marginTop: 4 }}>{o.cancelledByParent ? "By the parent" : o.cancelReason}</div>}
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {can.edit && o.status === "placed" && (
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          {!o.paid
                            ? <Button size="xs" variant="outline" leftIcon={<Check size={13} />} disabled={busyId === o.id} onClick={() => setPaying(o)}>Paid</Button>
                            : <Button size="xs" variant="ghost" leftIcon={<Undo2 size={13} />} disabled={busyId === o.id} title="Undo paid"
                                onClick={() => act(o.id, () => inventoryService.unpaid(o.id), "Marked not paid.")}>Not paid</Button>}
                          <Button size="xs" variant="primary" leftIcon={<PackageCheck size={13} />} disabled={busyId === o.id}
                            onClick={() => act(o.id, () => inventoryService.handOver(o.id), "Handed over. Stock updated.")}>Hand over</Button>
                          {!o.paid && <Button size="xs" variant="ghost" aria-label="Cancel order" title="Cancel order" disabled={busyId === o.id} onClick={() => setCancelling(o)}><X size={14} /></Button>}
                        </div>
                      )}
                      {can.edit && o.status === "handed_over" && !o.paid && (
                        <Button size="xs" variant="outline" leftIcon={<Check size={13} />} disabled={busyId === o.id} onClick={() => setPaying(o)}>Paid</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {paying && (
        <PaidDialog meta={meta} order={paying} onClose={() => setPaying(null)}
          onPaid={async mode => { const o = paying; setPaying(null); await act(o.id, () => inventoryService.paid(o.id, mode), "Marked paid."); }} />
      )}
      {cancelling && (
        <CancelDialog order={cancelling} onClose={() => setCancelling(null)}
          onCancel={async reason => { const o = cancelling; setCancelling(null); await act(o.id, () => inventoryService.cancel(o.id, reason), "Order cancelled."); }} />
      )}
    </div>
  );
}

function PaidDialog({ meta, order, onClose, onPaid }) {
  const [mode, setMode] = useState("cash");
  return (
    <Modal isOpen onClose={onClose} title={`Paid: order #${order.number}`}
      footer={(<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => onPaid(mode)}>Mark paid</Button></>)}>
      <p style={{ marginTop: 0 }}>{inr(order.total)} for {order.studentName}. Record how the parent paid at the office.</p>
      <Select label="Paid by" value={mode} onChange={e => setMode(e.target.value)} options={meta.paymentModes.map(m => ({ value: m.id, label: m.label }))} />
    </Modal>
  );
}

function CancelDialog({ order, onClose, onCancel }) {
  const [reason, setReason] = useState("");
  return (
    <Modal isOpen onClose={onClose} title={`Cancel order #${order.number}`}
      footer={(<><Button variant="ghost" onClick={onClose}>Keep order</Button><Button variant="danger" disabled={!reason.trim()} onClick={() => onCancel(reason.trim())}>Cancel order</Button></>)}>
      <p style={{ marginTop: 0 }}>The parent sees your reason in their app.</p>
      <Input label="Reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={200} autoFocus placeholder="For example: size 4 is out of stock until next week" />
    </Modal>
  );
}
