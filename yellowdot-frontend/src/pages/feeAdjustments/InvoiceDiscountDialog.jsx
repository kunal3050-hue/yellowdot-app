/**
 * InvoiceDiscountDialog.jsx — a one-off discount on one bill, opened from the
 * bill in Billing. Comes off before GST, so tax shrinks with it, and can never
 * take the bill below what the family has already paid (the server refuses).
 */
import { useState } from "react";
import { Button, Modal, Input, Select, useToast } from "../../components/ui";
import feeAdjustmentService, { feeAdjError, FEE_TYPE_LABELS } from "../../services/feeAdjustmentService";
import { errorBox } from "../reportCenter/reportUtils";

export default function InvoiceDiscountDialog({ invoice, onClose, onDone }) {
  const { show: toast } = useToast();
  const feeTypes = [...new Set(invoice.lines.filter(l => (l.kind || "fee") === "fee").map(l => l.feeType))];
  const [kind, setKind] = useState("percent");
  const [value, setValue] = useState("");
  const [feeType, setFeeType] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    setError("");
    try {
      const inv = await feeAdjustmentService.discountInvoice(invoice.invoiceId, { kind, value: Number(value), feeType, reason: reason.trim() });
      toast("Discount added to the bill.", "success");
      await onDone(inv);
    } catch (e) { setError(await feeAdjError(e, "Could not add the discount.")); }
    finally { setBusy(false); }
  }

  return (
    <Modal isOpen onClose={onClose} title="Add a discount to this bill"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" onClick={go} disabled={busy || !(Number(value) > 0) || !reason.trim()}>Add discount</Button>
        </>
      )}>
      {error && <div style={{ ...errorBox, marginBottom: 12 }}>{error}</div>}
      <p style={{ marginTop: 0 }}>Shown on the bill as a discount line under the fee. GST, if any, is worked out after it.</p>
      <div style={{ display: "grid", gap: 12 }}>
        <div style={{ display: "flex", gap: 12 }}>
          <Select label="Type" value={kind} onChange={e => setKind(e.target.value)}
            options={[{ value: "percent", label: "Percent off" }, { value: "fixed", label: "Rupees off" }]} />
          <Input label={kind === "percent" ? "Percent" : "Rupees"} type="number" min={0} value={value} onChange={e => setValue(e.target.value)} autoFocus />
        </div>
        <Select label="On" value={feeType} onChange={e => setFeeType(e.target.value)}
          options={[{ value: "", label: "Every fee on the bill" }, ...feeTypes.map(t => ({ value: t, label: FEE_TYPE_LABELS[t] || t }))]} />
        <Input label="Reason (printed on the bill)" value={reason} maxLength={60} onChange={e => setReason(e.target.value)} placeholder="For example: Joined mid-month" />
      </div>
    </Modal>
  );
}
