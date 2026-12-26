/**
 * ExpenseForm.jsx — add or edit one expense, with an optional receipt.
 * The expense is saved first, then the receipt is uploaded to it; if the
 * upload fails the expense is kept and the form says so.
 */
import { useState } from "react";
import { Paperclip, X } from "lucide-react";
import { Button, Modal, Input, Select } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import expenseService, { expenseError } from "../../services/expenseService";
import { muted, errorBox } from "../reportCenter/reportUtils";

const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

export default function ExpenseForm({ meta, expense, onClose, onSaved }) {
  const isNew = !expense;
  const [form, setForm] = useState(() => ({
    date:        expense?.date || schoolToday(),
    category:    expense?.category || "",
    amount:      expense ? String(expense.amount) : "",
    paidTo:      expense?.paidTo || "",
    paymentMode: expense?.paymentMode || "cash",
    note:        expense?.note || "",
  }));
  const [file, setFile] = useState(null);
  const [dropReceipt, setDropReceipt] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  function pickFile(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > meta.maxReceiptBytes) { setError("The receipt is too large. The limit is 5 MB."); return; }
    setError("");
    setFile(f);
  }

  async function submit(e) {
    e.preventDefault();
    if (!form.category) { setError("Choose a category."); return; }
    setSaving(true);
    setError("");
    let saved;
    try {
      saved = isNew ? await expenseService.create(form) : await expenseService.update(expense.id, form);
    } catch (err) {
      setError(await expenseError(err, "Could not save the expense."));
      setSaving(false);
      return;
    }
    try {
      if (file) saved = await expenseService.uploadReceipt(saved.id, file);
      else if (dropReceipt && expense?.receipt) saved = await expenseService.removeReceipt(saved.id);
    } catch (err) {
      setError(`The expense was saved, but the receipt was not: ${await expenseError(err, "upload failed.")} You can edit the expense to try again.`);
      setSaving(false);
      return;
    }
    setSaving(false);
    onSaved(saved, isNew);
  }

  const currentReceipt = !dropReceipt && !file ? expense?.receipt : null;
  const willNeedApproval = isNew && !meta.can?.approve;

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={isNew ? "Add expense" : "Edit expense"} closeOnBackdrop={!saving}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="expense-form" disabled={saving}>{saving ? "Saving…" : isNew ? "Add expense" : "Save"}</Button>
        </>
      )}>
      <form id="expense-form" onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        {error && <div style={{ ...errorBox, marginBottom: 0 }} role="alert">{error}</div>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Input label="Date" type="date" value={form.date} max={schoolToday()} onChange={set("date")} required />
          <Input label="Amount (₹)" inputMode="decimal" value={form.amount} onChange={set("amount")} placeholder="0" required autoFocus={isNew} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Select label="Category" value={form.category} onChange={set("category")} placeholder="Choose…" required
            options={meta.categories.map(c => ({ value: c.id, label: c.label }))} />
          <Select label="Paid by" value={form.paymentMode} onChange={set("paymentMode")}
            options={meta.paymentModes.map(m => ({ value: m.id, label: m.label }))} />
        </div>
        <Input label="Paid to" value={form.paidTo} onChange={set("paidTo")} maxLength={100} placeholder="Shop, vendor or person" />
        <Input label="Note" value={form.note} onChange={set("note")} maxLength={500} placeholder="What it was for (optional)" />

        <div>
          <div className="yd-label" style={{ marginBottom: 6 }}>Receipt</div>
          {currentReceipt && (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Paperclip size={14} aria-hidden /> <span>{currentReceipt.fileName}</span>
              <Button size="xs" variant="ghost" leftIcon={<X size={12} />} onClick={() => setDropReceipt(true)}>Remove</Button>
            </div>
          )}
          {file && (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Paperclip size={14} aria-hidden /> <span>{file.name}</span>
              <Button size="xs" variant="ghost" leftIcon={<X size={12} />} onClick={() => setFile(null)}>Remove</Button>
            </div>
          )}
          {!currentReceipt && !file && (
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", color: "var(--yd-charcoal)", fontSize: 13 }}>
              <Paperclip size={14} aria-hidden /> Attach a photo or PDF
              <input type="file" accept={ACCEPT} onChange={pickFile} style={{ display: "none" }} />
            </label>
          )}
          <p style={{ ...muted, margin: "4px 0 0" }}>JPG, PNG, WebP or PDF, up to 5 MB.</p>
        </div>

        {willNeedApproval && <p style={{ ...muted, margin: 0 }}>An owner or admin will approve this expense before it counts towards profit.</p>}
        {!isNew && expense.status === "rejected" && !meta.can?.approve && (
          <p style={{ ...muted, margin: 0 }}>Saving sends this expense back for approval.</p>
        )}
      </form>
    </Modal>
  );
}
