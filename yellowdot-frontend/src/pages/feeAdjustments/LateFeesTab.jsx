/**
 * LateFeesTab.jsx — the late-fee rule, bills carrying a late fee, waivers.
 *
 * Billing checks every hour and adds (or raises) the "Late fee" line on any
 * bill past its due date plus the grace days. A fee only ever goes up; it stops
 * once nothing but the fee itself is unpaid. A waiver removes it for good on
 * that bill.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Save, Play, Undo2 } from "lucide-react";
import { Button, Badge, Modal, Input, Select, Switch, KpiRow, KpiCard, useToast } from "../../components/ui";
import feeAdjustmentService, { feeAdjError } from "../../services/feeAdjustmentService";
import { ErrorLine } from "../reportCenter/reportKit";
import { muted, th, td, inr, num, fmtDate, fmtMonth } from "../reportCenter/reportUtils";
import { Section } from "./kit";
import { numInput, rowLabel } from "./kitStyles";

export default function LateFeesTab({ meta, settings, onSettings }) {
  const { show: toast } = useToast();
  const canEdit = meta.abilities?.edit;
  const [form, setForm] = useState(() => ({ ...settings.lateFee }));
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [waiving, setWaiving] = useState(null);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const load = useCallback(async () => {
    setError("");
    try { setData(await feeAdjustmentService.lateFees()); }
    catch (e) { setError(await feeAdjError(e, "Could not load late fees.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  async function save() {
    setSaving(true);
    try {
      const s = await feeAdjustmentService.saveSettings({ lateFee: {
        enabled: form.enabled, mode: form.mode, amount: Number(form.amount) || 0, cap: Number(form.cap) || 0,
        graceDays: Number(form.graceDays) || 0, ...(form.startsFrom ? { startsFrom: form.startsFrom } : {}),
      } });
      onSettings(s);
      setForm({ ...s.lateFee });
      toast(s.lateFee.enabled ? `Saved. Bills due from ${fmtDate(s.lateFee.startsFrom)} will be charged once overdue.` : "Saved. Late fees are off.", "success");
      await load();
    } catch (e) { toast(await feeAdjError(e, "Could not save."), "error"); }
    finally { setSaving(false); }
  }

  async function runNow() {
    setRunning(true);
    try {
      const r = await feeAdjustmentService.runLateFees();
      toast(r.charged?.length ? `Late fee charged on ${r.charged.length} bill${r.charged.length === 1 ? "" : "s"}.` : "Nothing new to charge.", "success");
      await load();
    } catch (e) { toast(await feeAdjError(e), "error"); }
    finally { setRunning(false); }
  }

  const live = (data?.invoices || []).filter(i => !i.lateFeeWaived);
  const waived = (data?.invoices || []).filter(i => i.lateFeeWaived);
  const example = form.mode === "per_day"
    ? `₹${form.amount || 0} a day after ${form.graceDays || 0} grace day${Number(form.graceDays) === 1 ? "" : "s"}${Number(form.cap) > 0 ? `, at most ₹${form.cap}` : ""}`
    : `₹${form.amount || 0} once, ${form.graceDays || 0} day${Number(form.graceDays) === 1 ? "" : "s"} after the due date`;

  return (
    <div>
      <Section
        title="Late fee rule"
        subtitle="Added automatically to an unpaid bill once it is past its due date plus the grace days."
        actions={canEdit && <Button variant="primary" leftIcon={<Save size={14} />} onClick={save} disabled={saving}>Save</Button>}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <Switch checked={form.enabled} onChange={v => set("enabled", v)} disabled={!canEdit} label="Charge late fees" />
          <span style={{ fontSize: 14, color: "var(--yd-charcoal)", fontWeight: 600 }}>
            {form.enabled ? `On — ${example}` : "Off — no late fees are charged"}
          </span>
        </div>
        <div style={{ display: "grid", gap: 10, maxWidth: 560 }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span style={rowLabel}>Type</span>
            <Select aria-label="Late fee type" value={form.mode} disabled={!canEdit} onChange={e => set("mode", e.target.value)}
              options={[{ value: "fixed", label: "A fixed amount, once" }, { value: "per_day", label: "An amount for each day late" }]} />
          </div>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span style={rowLabel}>{form.mode === "per_day" ? "Amount per day (₹)" : "Amount (₹)"}</span>
            <input type="number" min={0} style={numInput} value={form.amount} disabled={!canEdit} onChange={e => set("amount", e.target.value)} aria-label="Amount" />
          </div>
          {form.mode === "per_day" && (
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <span style={rowLabel}>Most per bill (₹)</span>
              <input type="number" min={0} style={numInput} value={form.cap} disabled={!canEdit} onChange={e => set("cap", e.target.value)} aria-label="Cap" />
              <span style={muted}>0 = no limit</span>
            </div>
          )}
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span style={rowLabel}>Grace days</span>
            <input type="number" min={0} max={90} style={numInput} value={form.graceDays} disabled={!canEdit} onChange={e => set("graceDays", e.target.value)} aria-label="Grace days" />
          </div>
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <span style={rowLabel}>Only bills due from</span>
            <input type="date" style={{ ...numInput, width: 160 }} value={form.startsFrom} disabled={!canEdit} onChange={e => set("startsFrom", e.target.value)} aria-label="Start date" />
            <span style={muted}>{form.startsFrom ? "" : "Set to today when you turn it on"}</span>
          </div>
        </div>
      </Section>

      <ErrorLine error={error} onRetry={load} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Bills with a late fee" value={data ? num(live.length) : "—"} loading={!data && !error}
          comparison={data ? inr(live.reduce((s, i) => s + i.lateFee, 0)) : undefined} />
        <KpiCard label="Due a late fee now" value={data ? num(data.dueNow.length) : "—"} loading={!data && !error}
          comparison={data ? (form.enabled ? "Charged at the next hourly check" : "Late fees are off") : undefined} />
        <KpiCard label="Waived" value={data ? num(waived.length) : "—"} loading={!data && !error} />
      </KpiRow>

      <Section
        title="Bills carrying a late fee"
        pad={false}
        actions={canEdit && settings.lateFee.enabled && data?.dueNow?.length > 0 && (
          <Button variant="outline" leftIcon={<Play size={14} />} onClick={runNow} disabled={running}>Charge {data.dueNow.length} now</Button>
        )}
      >
        {!data ? <p style={{ ...muted, padding: 14, margin: 0 }}>{error ? "" : "Loading…"}</p>
          : !data.invoices.length ? <p style={{ ...muted, padding: 14, margin: 0 }}>No bill has a late fee.</p>
            : (
              <div style={{ overflow: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                    <th style={th}>Bill</th><th style={th}>Child</th><th style={th}>Due</th>
                    <th style={{ ...th, textAlign: "right" }}>Late fee</th><th style={{ ...th, textAlign: "right" }}>Still owed</th>
                    <th style={th}>Status</th><th style={th} />
                  </tr></thead>
                  <tbody>
                    {data.invoices.map(i => (
                      <tr key={i.invoiceId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                        <td style={td}>
                          <Link to={`/billing/invoices/${i.invoiceId}`} style={{ fontWeight: 600 }}>{i.invoiceNumber}</Link>
                          <div style={muted}>{fmtMonth(i.period)}</div>
                        </td>
                        <td style={td}>{i.studentName}<div style={muted}>{i.class}</div></td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDate(i.dueDate)}</td>
                        <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{i.lateFeeWaived ? "—" : inr(i.lateFee)}</td>
                        <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{inr(i.balance)}</td>
                        <td style={td}>
                          {i.lateFeeWaived
                            ? <><Badge variant="neutral">Waived</Badge><div style={{ ...muted, marginTop: 4 }}>{i.lateFeeWaiveReason}</div></>
                            : <Badge variant={i.balance > 0 ? "warn" : "success"}>{i.balance > 0 ? "Unpaid" : "Paid"}</Badge>}
                        </td>
                        <td style={{ ...td, textAlign: "right" }}>
                          {canEdit && !i.lateFeeWaived && (
                            <Button size="xs" variant="ghost" leftIcon={<Undo2 size={13} />} onClick={() => setWaiving(i)}>Waive</Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </Section>

      {waiving && (
        <WaiveDialog invoice={waiving} onClose={() => setWaiving(null)}
          onDone={async () => { setWaiving(null); toast("Late fee waived.", "success"); await load(); }} />
      )}
    </div>
  );
}

export function WaiveDialog({ invoice, onClose, onDone }) {
  const { show: toast } = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try { await feeAdjustmentService.waiveLateFee(invoice.invoiceId, reason.trim()); await onDone(); }
    catch (e) { toast(await feeAdjError(e, "Could not waive the late fee."), "error"); }
    finally { setBusy(false); }
  }
  return (
    <Modal isOpen onClose={onClose} title="Waive this late fee"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!reason.trim() || busy} onClick={go}>Waive {inr(invoice.lateFee)}</Button>
        </>
      )}>
      <p style={{ marginTop: 0 }}>{invoice.invoiceNumber} for {invoice.studentName}. The late fee comes off this bill and is not charged on it again.</p>
      <Input label="Reason" value={reason} onChange={e => setReason(e.target.value)} maxLength={300} autoFocus placeholder="For example: parent was travelling" />
    </Modal>
  );
}
