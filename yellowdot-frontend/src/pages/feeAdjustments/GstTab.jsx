/**
 * GstTab.jsx — the school's GSTIN, a rate per fee type, and the month's report.
 *
 * Pre-school fees are generally exempt from GST, so every rate starts at 0%
 * and GST is off. When it is on, each new bill snapshots the rates and shows
 * CGST and SGST on the fee types that carry a rate; bills raised earlier are
 * never retaxed. The school's accountant should confirm which rates apply.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Save, Download } from "lucide-react";
import { Button, Input, Switch, KpiRow, KpiCard, useToast } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import feeAdjustmentService, { feeAdjError, FEE_TYPE_LABELS } from "../../services/feeAdjustmentService";
import { ErrorLine, MonthPicker } from "../reportCenter/reportKit";
import { muted, th, td, inr, num, fmtDate, fmtMonth } from "../reportCenter/reportUtils";
import { Section } from "./kit";
import { numInput } from "./kitStyles";

export default function GstTab({ meta, settings, onSettings }) {
  const { show: toast } = useToast();
  const canEdit = meta.abilities?.edit;
  const [form, setForm] = useState(() => JSON.parse(JSON.stringify(settings.gst)));
  const [saving, setSaving] = useState(false);
  const [month, setMonth] = useState(schoolToday().slice(0, 7));
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setRate = (t, v) => setForm(f => ({ ...f, rates: { ...f.rates, [t]: Number(v) } }));
  const setSac = (t, v) => setForm(f => ({ ...f, sac: { ...f.sac, [t]: v } }));

  const load = useCallback(async () => {
    setError("");
    setReport(null);
    try { setReport(await feeAdjustmentService.gst(month)); }
    catch (e) { setError(await feeAdjError(e, "Could not load the GST report.")); }
  }, [month]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  async function save() {
    setSaving(true);
    try {
      const s = await feeAdjustmentService.saveSettings({ gst: {
        enabled: form.enabled, gstin: form.gstin, legalName: form.legalName, rates: form.rates, sac: form.sac,
      } });
      onSettings(s);
      setForm(JSON.parse(JSON.stringify(s.gst)));
      toast(s.gst.enabled ? "Saved. New bills will show GST on fees with a rate." : "Saved. GST is off.", "success");
    } catch (e) { toast(await feeAdjError(e, "Could not save."), "error"); }
    finally { setSaving(false); }
  }

  async function download() {
    try { await feeAdjustmentService.downloadGst(month); }
    catch (e) { toast(await feeAdjError(e, "Could not download the file."), "error"); }
  }

  const taxed = meta.gstFeeTypes.filter(t => Number(form.rates[t]) > 0);

  return (
    <div>
      <Section
        title="GST settings"
        subtitle="Pre-school education fees are generally exempt from GST — check with your accountant before charging any. Rates apply to bills raised after you save."
        actions={canEdit && <Button variant="primary" leftIcon={<Save size={14} />} onClick={save} disabled={saving}>Save</Button>}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <Switch checked={form.enabled} onChange={v => set("enabled", v)} disabled={!canEdit} label="Charge GST" />
          <span style={{ fontSize: 14, color: "var(--yd-charcoal)", fontWeight: 600 }}>
            {form.enabled ? (taxed.length ? `On — ${taxed.map(t => `${FEE_TYPE_LABELS[t]} ${form.rates[t]}%`).join(", ")}` : "On — every fee is at 0% (exempt)") : "Off — bills carry no GST"}
          </span>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
          <div style={{ width: 240 }}><Input label="GSTIN" value={form.gstin} maxLength={15} disabled={!canEdit} onChange={e => set("gstin", e.target.value.toUpperCase())} placeholder="27ABCDE1234F1Z5" /></div>
          <div style={{ width: 320 }}><Input label="Legal name (optional)" value={form.legalName} maxLength={120} disabled={!canEdit} onChange={e => set("legalName", e.target.value)} /></div>
        </div>
        <table style={{ borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
            <th style={th}>Fee type</th><th style={th}>GST rate</th><th style={th}>SAC/HSN (optional)</th>
          </tr></thead>
          <tbody>
            {meta.gstFeeTypes.map(t => (
              <tr key={t} style={{ borderTop: "1px solid var(--yd-border)" }}>
                <td style={td}>{FEE_TYPE_LABELS[t] || t}</td>
                <td style={td}>
                  <select value={form.rates[t] || 0} disabled={!canEdit} onChange={e => setRate(t, e.target.value)} style={{ ...numInput, width: 150 }} aria-label={`${t} GST rate`}>
                    {meta.gstRates.map(r => <option key={r} value={r}>{r === 0 ? "0% (exempt)" : `${r}%`}</option>)}
                  </select>
                </td>
                <td style={td}>
                  <input value={form.sac[t] || ""} disabled={!canEdit} maxLength={8} onChange={e => setSac(t, e.target.value.replace(/\D/g, ""))} style={{ ...numInput, width: 110 }} aria-label={`${t} SAC code`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p style={{ ...muted, margin: "8px 0 0" }}>CGST and SGST are each half the rate. GST is worked out on the fee after discounts.</p>
      </Section>

      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
        <MonthPicker value={month} onChange={setMonth} />
        <div style={{ flex: 1 }} />
        {meta.abilities?.export && <Button variant="outline" leftIcon={<Download size={14} />} onClick={download} disabled={!report?.rows?.length}>Download CSV</Button>}
      </div>

      <ErrorLine error={error} onRetry={load} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Taxable value" value={report ? inr(report.totals.taxable) : "—"} loading={!report && !error} comparison={report ? `${num(report.totals.invoices)} bills with GST` : undefined} />
        <KpiCard label="CGST" value={report ? inr(report.totals.cgst) : "—"} loading={!report && !error} />
        <KpiCard label="SGST" value={report ? inr(report.totals.sgst) : "—"} loading={!report && !error} />
      </KpiRow>

      {report?.byRate?.length > 0 && (
        <Section title={`By rate — ${fmtMonth(month)}`} pad={false}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
              <th style={th}>Fee type</th><th style={th}>Rate</th><th style={{ ...th, textAlign: "right" }}>Taxable</th>
              <th style={{ ...th, textAlign: "right" }}>CGST</th><th style={{ ...th, textAlign: "right" }}>SGST</th>
            </tr></thead>
            <tbody>
              {report.byRate.map(r => (
                <tr key={`${r.rate}${r.feeType}`} style={{ borderTop: "1px solid var(--yd-border)" }}>
                  <td style={td}>{FEE_TYPE_LABELS[r.feeType] || r.feeType}</td><td style={td}>{r.rate}%</td>
                  <td style={{ ...td, textAlign: "right" }}>{inr(r.taxable)}</td>
                  <td style={{ ...td, textAlign: "right" }}>{inr(r.cgst)}</td>
                  <td style={{ ...td, textAlign: "right" }}>{inr(r.sgst)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <Section title={`Bills with GST — ${fmtMonth(month)}`} pad={false}
        subtitle="By bill date. Credit notes come off a bill after tax, so they are listed but do not reduce the GST.">
        {!report ? <p style={{ ...muted, padding: 14, margin: 0 }}>{error ? "" : "Loading…"}</p>
          : !report.rows.length ? <p style={{ ...muted, padding: 14, margin: 0 }}>No bills with GST in {fmtMonth(month)}.</p>
            : (
              <div style={{ overflow: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                    <th style={th}>Bill</th><th style={th}>Date</th><th style={th}>Child</th><th style={th}>Rate</th>
                    <th style={{ ...th, textAlign: "right" }}>Taxable</th><th style={{ ...th, textAlign: "right" }}>CGST</th>
                    <th style={{ ...th, textAlign: "right" }}>SGST</th><th style={{ ...th, textAlign: "right" }}>Bill total</th>
                  </tr></thead>
                  <tbody>
                    {report.rows.map(r => (
                      <tr key={r.invoiceId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                        <td style={td}><Link to={`/billing/invoices/${r.invoiceId}`}>{r.invoiceNumber}</Link></td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDate(r.invoiceDate)}</td>
                        <td style={td}>{r.studentName}<div style={muted}>{r.class}</div></td>
                        <td style={td}>{r.rates}%</td>
                        <td style={{ ...td, textAlign: "right" }}>{inr(r.taxable)}</td>
                        <td style={{ ...td, textAlign: "right" }}>{inr(r.cgst)}</td>
                        <td style={{ ...td, textAlign: "right" }}>{inr(r.sgst)}</td>
                        <td style={{ ...td, textAlign: "right" }}>{inr(r.totalAmount)}{r.creditNotes < 0 && <div style={muted}>credit {inr(r.creditNotes)}</div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </Section>
    </div>
  );
}
