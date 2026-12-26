/**
 * AssetsTab.jsx — the fixed-asset register: furniture, electronics, play
 * equipment… with tag, quantity, location, condition and purchase details.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Download, Pencil, Trash2 } from "lucide-react";
import { Button, Badge, Modal, Input, Select, useToast } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import inventoryService, { inventoryError } from "../../services/inventoryService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, th, td, inr, num, fmtDate, errorBox } from "../reportCenter/reportUtils";

const CONDITION_VARIANT = { new: "success", good: "success", fair: "info", needs_repair: "warn", broken: "danger", disposed: "neutral" };

export default function AssetsTab({ meta, onChanged }) {
  const { show: toast } = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [condition, setCondition] = useState("");
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const can = meta.can || {};

  const load = useCallback(async () => {
    setError("");
    try { setRows(await inventoryService.assets()); }
    catch (e) { setError(await inventoryError(e, "Could not load assets.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => (rows || []).filter(r => {
    if (category && r.category !== category) return false;
    if (condition ? r.condition !== condition : r.condition === "disposed") return false;
    const s = q.trim().toLowerCase();
    return !s || `${r.name} ${r.tag} ${r.location} ${r.supplier}`.toLowerCase().includes(s);
  }), [rows, category, condition, q]);

  const done = async msg => { toast(msg, "success"); await load(); onChanged?.(); };

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <Input aria-label="Search" placeholder="Search assets" value={q} onChange={e => setQ(e.target.value)} style={{ width: 220 }} />
        <Select aria-label="Category" value={category} onChange={e => setCategory(e.target.value)}
          options={[{ value: "", label: "All categories" }, ...meta.assetCategories.map(c => ({ value: c.id, label: c.label }))]} />
        <Select aria-label="Condition" value={condition} onChange={e => setCondition(e.target.value)}
          options={[{ value: "", label: "In use (not disposed)" }, ...meta.conditions.map(c => ({ value: c.id, label: c.label }))]} />
        <div style={{ flex: 1 }} />
        {can.export && <Button variant="outline" leftIcon={<Download size={14} />} disabled={!rows?.length}
          onClick={() => inventoryService.downloadAssets().catch(async e => toast(await inventoryError(e, "Could not download the file."), "error"))}>Download CSV</Button>}
        {can.create && <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setEditing("new")}>Add asset</Button>}
      </div>

      <ErrorLine error={error} onRetry={load} />

      <section style={{ ...card, marginBottom: 16 }}>
        {!rows ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>{error ? "" : "Loading…"}</p>
        ) : !shown.length ? (
          <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>{rows.length ? "No assets match." : "No assets yet. Add furniture, electronics, play equipment and anything else the school owns."}</p>
        ) : (
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                  <th style={th}>Asset</th><th style={th}>Category</th><th style={{ ...th, textAlign: "right" }}>Qty</th>
                  <th style={th}>Location</th><th style={th}>Condition</th><th style={th}>Bought</th>
                  <th style={{ ...th, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(r => (
                  <tr key={r.id} style={{ borderTop: "1px solid var(--yd-border)" }}>
                    <td style={td}>
                      <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{r.name}</div>
                      <div style={muted}>{[r.tag && `Tag ${r.tag}`, r.note].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td style={{ ...td, ...muted }}>{r.categoryLabel}</td>
                    <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{num(r.quantity)}</td>
                    <td style={{ ...td, ...muted }}>{r.location || "—"}</td>
                    <td style={td}><Badge variant={CONDITION_VARIANT[r.condition] || "neutral"}>{r.conditionLabel}</Badge></td>
                    <td style={td}>
                      <div>{r.purchaseDate ? fmtDate(r.purchaseDate) : "—"}{r.purchasePrice ? ` · ${inr(r.purchasePrice)}` : ""}</div>
                      <div style={muted}>
                        {[r.supplier, r.warrantyUntil && (r.warrantyUntil >= schoolToday() ? `warranty to ${fmtDate(r.warrantyUntil)}` : "warranty over")].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                      {can.edit && <Button size="xs" variant="ghost" aria-label="Edit" title="Edit" onClick={() => setEditing(r)}><Pencil size={14} /></Button>}
                      {can.delete && <Button size="xs" variant="ghost" aria-label="Delete" title="Delete" onClick={() => setDeleting(r)}><Trash2 size={14} /></Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && <AssetForm meta={meta} asset={editing === "new" ? null : editing} onClose={() => setEditing(null)}
        onSaved={async isNew => { setEditing(null); await done(isNew ? "Asset added." : "Asset saved."); }} />}

      <Modal isOpen={!!deleting} onClose={() => setDeleting(null)} title="Delete this asset?"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" onClick={async () => {
              const a = deleting; setDeleting(null);
              try { await inventoryService.removeAsset(a.id); await done("Asset deleted."); }
              catch (e) { toast(await inventoryError(e), "error"); }
            }}>Delete</Button>
          </>
        )}>
        {deleting && <p style={{ margin: 0 }}>{deleting.name}{deleting.tag ? ` (${deleting.tag})` : ""}. This cannot be undone. If the asset was thrown away or sold, set its condition to Disposed instead to keep the record.</p>}
      </Modal>
    </div>
  );
}

function AssetForm({ meta, asset, onClose, onSaved }) {
  const isNew = !asset;
  const [form, setForm] = useState(() => ({
    name: asset?.name || "", tag: asset?.tag || "", category: asset?.category || "", quantity: String(asset?.quantity || 1),
    location: asset?.location || "", condition: asset?.condition || "good",
    purchaseDate: asset?.purchaseDate || "", purchasePrice: asset?.purchasePrice ? String(asset.purchasePrice) : "",
    supplier: asset?.supplier || "", warrantyUntil: asset?.warrantyUntil || "", note: asset?.note || "",
  }));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    if (!form.category) { setError("Choose a category."); return; }
    setSaving(true); setError("");
    try {
      if (isNew) await inventoryService.createAsset(form);
      else await inventoryService.updateAsset(asset.id, form);
      onSaved(isNew);
    } catch (err) { setError(await inventoryError(err, "Could not save the asset.")); setSaving(false); }
  }

  return (
    <Modal isOpen onClose={saving ? () => {} : onClose} title={isNew ? "Add asset" : "Edit asset"} closeOnBackdrop={!saving}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="asset-form" disabled={saving}>{saving ? "Saving…" : isNew ? "Add asset" : "Save"}</Button>
        </>
      )}>
      <form id="asset-form" onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        {error && <div style={{ ...errorBox, marginBottom: 0 }} role="alert">{error}</div>}
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 12 }}>
          <Input label="Name" value={form.name} onChange={set("name")} maxLength={80} required autoFocus={isNew} placeholder="Kids chair (blue)" />
          <Input label="Asset tag" value={form.tag} onChange={set("tag")} maxLength={40} placeholder="F-001 (optional)" />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          <Select label="Category" value={form.category} onChange={set("category")} placeholder="Choose…" required
            options={meta.assetCategories.map(c => ({ value: c.id, label: c.label }))} />
          <Input label="Quantity" inputMode="numeric" value={form.quantity} onChange={set("quantity")} required />
          <Select label="Condition" value={form.condition} onChange={set("condition")} options={meta.conditions.map(c => ({ value: c.id, label: c.label }))} />
        </div>
        <Input label="Location" value={form.location} onChange={set("location")} maxLength={80} placeholder="Butterfly Room" />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Input label="Bought on" type="date" value={form.purchaseDate} max={schoolToday()} onChange={set("purchaseDate")} />
          <Input label="Price (₹)" inputMode="decimal" value={form.purchasePrice} onChange={set("purchasePrice")} placeholder="Optional" />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Input label="Supplier" value={form.supplier} onChange={set("supplier")} maxLength={80} placeholder="Optional" />
          <Input label="Warranty until" type="date" value={form.warrantyUntil} onChange={set("warrantyUntil")} />
        </div>
        <Input label="Note" value={form.note} onChange={set("note")} maxLength={300} placeholder="Optional" />
      </form>
    </Modal>
  );
}
