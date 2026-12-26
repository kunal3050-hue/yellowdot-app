/**
 * StockTab.jsx — every stock item with its quantity, low-stock flag and
 * store price. Quantity changes only through Stock in / Stock out / Count,
 * each recorded in Stock history; the item form never edits qty after the
 * opening stock.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Download, Pencil, Trash2, ArrowDownToLine, ArrowUpFromLine, ClipboardCheck, Store } from "lucide-react";
import { Button, Badge, Modal, Input, Select, useToast } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import inventoryService, { inventoryError } from "../../services/inventoryService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, th, td, inr, num, errorBox } from "../reportCenter/reportUtils";

export default function StockTab({ meta, onChanged }) {
  const { show: toast } = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [view, setView] = useState("active");   // active | low | store | inactive
  const [editing, setEditing] = useState(null); // null | "new" | item
  const [moving, setMoving] = useState(null);   // { item, type }
  const [deleting, setDeleting] = useState(null);

  const can = meta.can || {};
  const load = useCallback(async () => {
    setError("");
    try { setRows(await inventoryService.items()); }
    catch (e) { setError(await inventoryError(e, "Could not load stock.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (rows || []).filter(r => {
    if (view === "inactive" ? r.active : !r.active) return false;
    if (view === "low" && !(r.low || r.qty === 0)) return false;
    if (view === "store" && !r.forSale) return false;
    if (category && r.category !== category) return false;
    const s = q.trim().toLowerCase();
    return !s || `${r.name} ${r.variantLabel} ${r.storeGroup} ${r.location}`.toLowerCase().includes(s);
  }), [rows, view, category, q]);

  const done = async msg => { toast(msg, "success"); await load(); onChanged?.(); };

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <Input aria-label="Search" placeholder="Search items" value={q} onChange={e => setQ(e.target.value)} style={{ width: 220 }} />
        <Select aria-label="Show" value={view} onChange={e => setView(e.target.value)} options={[
          { value: "active", label: "All active items" }, { value: "low", label: "Low or out of stock" },
          { value: "store", label: "Sold in the store" }, { value: "inactive", label: "Switched off" },
        ]} />
        <Select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)}
          options={[{ value: "", label: "All categories" }, ...meta.itemCategories.map(c => ({ value: c.id, label: c.label }))]} />
        <div style={{ flex: 1 }} />
        {can.export && <Button variant="outline" leftIcon={<Download size={14} />} disabled={!rows?.length}
          onClick={() => inventoryService.downloadItems().catch(async e => toast(await inventoryError(e, "Could not download the file."), "error"))}>Download CSV</Button>}
        {can.create && <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setEditing("new")}>Add item</Button>}
      </div>

      <ErrorLine error={error} onRetry={load} />

      <section style={{ ...card, marginBottom: 16 }}>
        {!rows ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>{error ? "" : "Loading…"}</p>
        ) : !shown.length ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>
            {rows.length ? "No items match." : "No stock items yet. Add stationery, art supplies, uniforms or anything else the school keeps."}
          </p>
        ) : (
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                  <th style={th}>Item</th><th style={th}>Category</th>
                  <th style={{ ...th, textAlign: "right" }}>In stock</th>
                  <th style={th}>Location</th><th style={th}>Store</th>
                  <th style={{ ...th, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(r => (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--yd-border)" }}>
                    <td style={{ ...td, minWidth: 200 }}>
                      <div style={{ color: "var(--yd-charcoal)", fontWeight: 600 }}>{r.name}</div>
                      {r.variantLabel && !r.name.toLowerCase().includes(r.variantLabel.toLowerCase()) && <div style={muted}>{r.variantLabel}</div>}
                      {r.note && <div style={muted}>{r.note}</div>}
                    </td>
                    <td style={{ ...td, ...muted }}>{r.categoryLabel}</td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                      <div style={{ fontWeight: 650, color: r.qty === 0 ? "var(--yd-danger)" : "var(--yd-charcoal)" }}>{num(r.qty)} {r.unit}</div>
                      {r.qty === 0 ? <Badge variant="danger">Out of stock</Badge>
                        : r.low ? <Badge variant="warn">Low · reorder at {num(r.reorderLevel)}</Badge>
                        : r.reorderLevel > 0 ? <div style={muted}>reorder at {num(r.reorderLevel)}</div> : null}
                    </td>
                    <td style={{ ...td, ...muted }}>{r.location || "—"}</td>
                    <td style={td}>
                      {r.forSale ? (
                        <>
                          <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{inr(r.price)}</div>
                          {r.storeGroup && <div style={muted}>{r.storeGroup}</div>}
                        </>
                      ) : <span style={muted}>—</span>}
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {can.edit && (
                        <>
                          <Button size="xs" variant="outline" leftIcon={<ArrowDownToLine size={13} />} onClick={() => setMoving({ item: r, type: "in" })}>In</Button>{" "}
                          <Button size="xs" variant="outline" leftIcon={<ArrowUpFromLine size={13} />} disabled={r.qty === 0} onClick={() => setMoving({ item: r, type: "out" })}>Out</Button>{" "}
                          <Button size="xs" variant="ghost" aria-label="Stock count" title="Stock count" onClick={() => setMoving({ item: r, type: "adjust" })}><ClipboardCheck size={14} /></Button>
                          <Button size="xs" variant="ghost" aria-label="Edit" title="Edit" onClick={() => setEditing(r)}><Pencil size={14} /></Button>
                        </>
                      )}
                      {can.delete && <Button size="xs" variant="ghost" aria-label="Delete" title="Delete" onClick={() => setDeleting(r)}><Trash2 size={14} /></Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && (
        <ItemForm meta={meta} item={editing === "new" ? null : editing} onClose={() => setEditing(null)}
          onSaved={async isNew => { setEditing(null); await done(isNew ? "Item added." : "Item saved."); }} />
      )}
      {moving && (
        <MoveDialog meta={meta} {...moving} onClose={() => setMoving(null)}
          onSaved={async msg => { setMoving(null); await done(msg); }} />
      )}
      <Modal isOpen={!!deleting} onClose={() => setDeleting(null)} title="Delete this item?"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" onClick={async () => {
              const it = deleting; setDeleting(null);
              try { await inventoryService.removeItem(it.id); await done("Item deleted."); }
              catch (e) { toast(await inventoryError(e), "error"); }
            }}>Delete</Button>
          </>
        )}>
        {deleting && <p style={{ margin: 0 }}>{deleting.name}{deleting.variantLabel ? ` (${deleting.variantLabel})` : ""}. Its stock history is kept. To stop using an item without losing it, edit it and switch it off instead.</p>}
      </Modal>
    </div>
  );
}

function ItemForm({ meta, item, onClose, onSaved }) {
  const isNew = !item;
  const [form, setForm] = useState(() => ({
    name: item?.name || "", category: item?.category || "", unit: item?.unit || "pcs",
    qty: "", reorderLevel: item ? String(item.reorderLevel || "") : "",
    location: item?.location || "", note: item?.note || "", active: item ? item.active : true,
    forSale: item?.forSale || false, price: item?.price ? String(item.price) : "",
    storeGroup: item?.storeGroup || "", variantLabel: item?.variantLabel || "", storeNote: item?.storeNote || "",
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  async function submit(e) {
    e.preventDefault();
    if (!form.category) { setError("Choose a category."); return; }
    setSaving(true); setError("");
    const body = { ...form };
    if (!isNew) delete body.qty;
    try {
      if (isNew) await inventoryService.createItem(body);
      else await inventoryService.updateItem(item.id, body);
      onSaved(isNew);
    } catch (err) { setError(await inventoryError(err, "Could not save the item.")); setSaving(false); }
  }

  const check = { display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--yd-charcoal)", cursor: "pointer" };
  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={isNew ? "Add stock item" : "Edit item"} closeOnBackdrop={!saving}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="item-form" disabled={saving}>{saving ? "Saving…" : isNew ? "Add item" : "Save"}</Button>
        </>
      )}>
      <form id="item-form" onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        {error && <div style={{ ...errorBox, marginBottom: 0 }} role="alert">{error}</div>}
        <Input label="Name" value={form.name} onChange={set("name")} maxLength={80} required autoFocus={isNew} placeholder="For example: Wax crayons, 12 colours" />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Select label="Category" value={form.category} onChange={set("category")} placeholder="Choose…" required
            options={meta.itemCategories.map(c => ({ value: c.id, label: c.label }))} />
          <Select label="Unit" value={form.unit} onChange={set("unit")} options={meta.units.map(u => ({ value: u, label: u }))} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          {isNew
            ? <Input label="Opening stock" inputMode="decimal" value={form.qty} onChange={set("qty")} placeholder="0" />
            : <div><div className="yd-label" style={{ marginBottom: 6 }}>In stock</div><div style={{ fontWeight: 600 }}>{num(item.qty)} {item.unit}</div><div style={muted}>Change with Stock in, Out or Count.</div></div>}
          <Input label="Reorder when at or below" inputMode="decimal" value={form.reorderLevel} onChange={set("reorderLevel")} placeholder="0 = no alert" />
        </div>
        <Input label="Location" value={form.location} onChange={set("location")} maxLength={80} placeholder="Store room, shelf 2 (optional)" />
        <Input label="Note" value={form.note} onChange={set("note")} maxLength={300} placeholder="Optional" />
        <label style={check}><input type="checkbox" checked={form.active} onChange={set("active")} /> Active (untick to switch the item off without deleting it)</label>

        <div style={{ borderTop: "1px solid var(--yd-border)", paddingTop: 12 }}>
          <label style={check}><Store size={14} aria-hidden /><input type="checkbox" checked={form.forSale} onChange={set("forSale")} /> Sell this in the school store (parents order on the app and pay at school)</label>
          {form.forSale && (
            <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
                <Input label="Price (₹)" inputMode="decimal" value={form.price} onChange={set("price")} placeholder="0" required />
                <Input label="Store group" value={form.storeGroup} onChange={set("storeGroup")} maxLength={80} placeholder="School T-shirt" />
                <Input label="Size or variant" value={form.variantLabel} onChange={set("variantLabel")} maxLength={40} placeholder="Size 4" />
              </div>
              <p style={{ ...muted, margin: 0 }}>Items with the same store group show to parents as one product with a choice of sizes. Add one item per size so each size has its own stock.</p>
              <Input label="Description for parents" value={form.storeNote} onChange={set("storeNote")} maxLength={300} placeholder="Optional" />
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}

const MOVE = {
  in:     { title: "Stock in",    button: "Add stock",    done: "Stock added." },
  out:    { title: "Stock out",   button: "Take out",     done: "Stock taken out." },
  adjust: { title: "Stock count", button: "Save count",   done: "Stock count saved." },
};

function MoveDialog({ meta, item, type, onClose, onSaved }) {
  const [form, setForm] = useState({ qty: "", reason: "used", supplier: "", unitCost: "", date: schoolToday(), note: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));
  const m = MOVE[type];

  async function submit(e) {
    e.preventDefault();
    setSaving(true); setError("");
    try {
      const fn = type === "in" ? inventoryService.stockIn : type === "out" ? inventoryService.stockOut : inventoryService.count;
      await fn(item.id, form);
      onSaved(m.done);
    } catch (err) { setError(await inventoryError(err, "Could not save.")); setSaving(false); }
  }

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={`${m.title}: ${item.name}${item.variantLabel ? ` · ${item.variantLabel}` : ""}`} closeOnBackdrop={!saving}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="move-form" disabled={saving}>{saving ? "Saving…" : m.button}</Button>
        </>
      )}>
      <form id="move-form" onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        {error && <div style={{ ...errorBox, marginBottom: 0 }} role="alert">{error}</div>}
        <p style={{ ...muted, margin: 0 }}>Now in stock: <strong>{num(item.qty)} {item.unit}</strong></p>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Input label={type === "adjust" ? `Counted (${item.unit})` : `Quantity (${item.unit})`} inputMode="decimal" value={form.qty} onChange={set("qty")} required autoFocus />
          {type !== "adjust" && <Input label="Date" type="date" value={form.date} max={schoolToday()} onChange={set("date")} />}
        </div>
        {type === "in" && (
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
            <Input label="Supplier" value={form.supplier} onChange={set("supplier")} maxLength={80} placeholder="Optional" />
            <Input label="Cost per unit (₹)" inputMode="decimal" value={form.unitCost} onChange={set("unitCost")} placeholder="Optional" />
          </div>
        )}
        {type === "out" && (
          <Select label="Why" value={form.reason} onChange={set("reason")} options={meta.outReasons.map(r => ({ value: r.id, label: r.label }))} />
        )}
        <Input label={type === "adjust" ? "Why the count differs" : "Note"} value={form.note} onChange={set("note")} maxLength={300}
          required={type === "adjust"} placeholder={type === "adjust" ? "Monthly stock count" : "Optional"} />
        {type === "in" && <p style={{ ...muted, margin: 0 }}>Record the bill in Expense &amp; Profit if you paid for this stock; Inventory does not add expenses.</p>}
      </form>
    </Modal>
  );
}
