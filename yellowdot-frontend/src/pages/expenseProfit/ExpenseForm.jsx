/**
 * ExpenseForm.jsx — add or edit one expense, in a panel beside the page.
 *
 * Amount and name first. Naming someone paid before fills in the category and
 * how it was paid, unless those were already chosen by hand.
 *
 * The expense is saved first, then the receipt is uploaded to it. If the upload
 * fails the expense is kept and the form says so; `savedId` makes the next Save
 * a change to that expense, so trying again cannot add it twice.
 */
import { useEffect, useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";
import { Button, Drawer, Input, Select } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import expenseService, { expenseError } from "../../services/expenseService";
import { errorBox } from "../reportCenter/reportUtils";
import { payeeFor, payeesOf } from "./expenseView";

const TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const blank = (from = {}) => ({
  date:        from.date || schoolToday(),
  category:    from.category || "",
  amount:      from.amount !== undefined ? String(from.amount) : "",
  paidTo:      from.paidTo || "",
  paymentMode: from.paymentMode || "cash",
  note:        from.note || "",
});

export default function ExpenseForm({ meta, expense, start, onClose, onSaved }) {
  const [form, setForm] = useState(() => blank(expense || start));
  const [savedId, setSavedId] = useState(expense?.id || "");
  const [file, setFile] = useState(null);
  const [dropReceipt, setDropReceipt] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState("");            // "" | "close" | "again"
  const [payees, setPayees] = useState(() => new Map());
  // Chosen by hand (or given), so naming a payee must not change them.
  const [own, setOwn] = useState({ category: !!(expense || start?.category), paymentMode: !!(expense || start?.paymentMode) });
  const [given, setGiven] = useState(!!start?.category);  // opened from last month's bill, so nothing was guessed
  const amountRef = useRef(null);
  const isNew = !expense;
  const kept = isNew && savedId;                        // added, but its receipt did not upload

  useEffect(() => {
    if (!isNew) return undefined;
    let live = true;
    // Only a convenience: without it the form still works, so a failure is silent.
    expenseService.list().then(rows => { if (live) setPayees(payeesOf(rows)); }).catch(() => {});
    return () => { live = false; };
  }, [isNew]);

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));
  const choose = k => e => { setOwn(o => ({ ...o, [k]: true })); set(k)(e); };

  function setPaidTo(e) {
    const paidTo = e.target.value;
    const known = isNew ? payeeFor(payees, paidTo) : null;
    setForm(f => ({
      ...f, paidTo,
      ...(known && !own.category ? { category: known.category } : {}),
      ...(known && !own.paymentMode ? { paymentMode: known.paymentMode } : {}),
    }));
  }

  function takeFile(f) {
    if (!f) return;
    if (!TYPES.includes(f.type)) { setError("A receipt must be a photo (JPG, PNG, WebP) or a PDF."); return; }
    if (f.size > meta.maxReceiptBytes) { setError("The receipt is too large. The limit is 5 MB."); return; }
    setError("");
    setFile(f);
  }

  async function submit(e) {
    e.preventDefault();
    if (saving) return;
    const again = e.nativeEvent.submitter?.value === "again";
    if (!form.category) { setError("Choose a category."); return; }
    setSaving(again ? "again" : "close");
    setError("");
    let saved;
    try {
      saved = savedId ? await expenseService.update(savedId, form) : await expenseService.create(form);
    } catch (err) {
      setError(await expenseError(err, "Could not save the expense."));
      setSaving("");
      return;
    }
    setSavedId(saved.id);
    try {
      if (file) saved = await expenseService.uploadReceipt(saved.id, file);
      else if (dropReceipt && expense?.receipt) saved = await expenseService.removeReceipt(saved.id);
    } catch (err) {
      setError(`The expense was saved, but the receipt was not: ${await expenseError(err, "upload failed.")} Save to try the receipt again, or remove it.`);
      setSaving("");
      return;
    }
    setSaving("");
    onSaved(saved, isNew);
    if (!again) { onClose(); return; }
    setForm(blank({ date: form.date }));
    setSavedId("");
    setFile(null);
    setOwn({ category: false, paymentMode: false });
    setGiven(false);
    setPayees(p => { const next = payeesOf([saved]); return new Map([...p, ...next]); });
    amountRef.current?.focus();
  }

  // Closing after the expense was added but its receipt failed: the page still has to show it.
  function close() {
    if (saving) return;
    if (kept) onSaved({ id: savedId, month: form.date.slice(0, 7), status: meta.can?.approve ? "approved" : "pending" }, true);
    onClose();
  }

  const currentReceipt = !dropReceipt && !file ? expense?.receipt : null;
  const attached = currentReceipt?.fileName || file?.name;
  const known = isNew && !given ? payeeFor(payees, form.paidTo) : null;
  const sameAsLast = known && known.category === form.category && known.paymentMode === form.paymentMode;
  const mode = meta.paymentModes.find(m => m.id === form.paymentMode)?.label;

  return (
    <Drawer isOpen onClose={close} width={500} title={isNew ? "Add expense" : "Edit expense"} className="ep-drawer"
      footer={(
        <>
          {isNew && <Button variant="outline" type="submit" form="expense-form" value="again" disabled={!!saving}>{saving === "again" ? "Saving…" : "Save and add another"}</Button>}
          <Button variant="primary" type="submit" form="expense-form" value="close" disabled={!!saving}>{saving === "close" ? "Saving…" : isNew ? "Save expense" : "Save changes"}</Button>
        </>
      )}>
      <form id="expense-form" className="ep-form" onSubmit={submit}>
        {error && <div style={{ ...errorBox, marginBottom: 0 }} role="alert">{error}</div>}
        <div className="ep-big">
          <Input ref={amountRef} label="Amount" leftIcon="₹" inputMode="decimal" value={form.amount} onChange={set("amount")} placeholder="0" required autoFocus autoComplete="off" />
        </div>
        <div>
          <Input label="Paid to" value={form.paidTo} onChange={setPaidTo} maxLength={100} placeholder="Shop, vendor or person" list="ep-payees" autoComplete="off" />
          <datalist id="ep-payees">{[...payees.values()].map(p => <option key={p.name} value={p.name} />)}</datalist>
          {sameAsLast && <p className="ep-hint">Same as last time: {known.categoryLabel}, {mode}. Change below if needed.</p>}
        </div>
        <div className="ep-two">
          <Select label="Category" value={form.category} onChange={choose("category")} placeholder="Choose…" required
            options={meta.categories.map(c => ({ value: c.id, label: c.label }))} />
          <Select label="Paid by" value={form.paymentMode} onChange={choose("paymentMode")}
            options={meta.paymentModes.map(m => ({ value: m.id, label: m.label }))} />
        </div>
        <Input label="Date" type="date" value={form.date} max={schoolToday()} onChange={set("date")} required />

        <div>
          <div className="yd-label" style={{ marginBottom: 6 }}>Receipt <em>optional</em></div>
          {attached ? (
            <div className="ep-file">
              <Paperclip size={15} aria-hidden /><span>{attached}</span>
              <button type="button" aria-label="Remove the receipt" onClick={() => (file ? setFile(null) : setDropReceipt(true))}><X size={15} aria-hidden /></button>
            </div>
          ) : (
            <label className={`ep-drop ${over ? "ep-drop--over" : ""}`}
              onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
              onDrop={e => { e.preventDefault(); setOver(false); takeFile(e.dataTransfer.files?.[0]); }}>
              <b>Drop a photo or PDF here</b><span>or choose a file · up to 5 MB</span>
              <input type="file" accept={TYPES.join(",")} onChange={e => { takeFile(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          )}
        </div>
        <Input label="Note (optional)" value={form.note} onChange={set("note")} maxLength={500} placeholder="What it was for" />

        {isNew && !meta.can?.approve && <p className="ep-hint">An owner or admin will approve this expense before it counts towards profit.</p>}
        {!isNew && expense.status === "rejected" && !meta.can?.approve && <p className="ep-hint">Saving sends this expense back for approval.</p>}
      </form>
    </Drawer>
  );
}
