/**
 * TallyReport.jsx — Report Center · Tally export (owners and admins)
 * ─────────────────────────────────────────────────────────────────────
 * The school's fee invoices, receipts, approved expenses, paid refunds and
 * payroll for a period, as accounting vouchers:
 *   · Ledger masters (XML) — import once, so every ledger the vouchers name exists
 *   · Vouchers (XML)       — Gateway of Tally → Import → Transactions
 *   · Day book (CSV)       — the same vouchers, one row per ledger line
 * The preview table is the vouchers file, voucher by voucher. Ledger names
 * are the school's own (Ledger names drawer), saved on the server.
 */
import { useState } from "react";
import { Download, Settings2, AlertTriangle } from "lucide-react";
import { Button, KpiRow, KpiCard, useToast } from "../../components/ui";
import reportCenterService, { reportError } from "../../services/reportCenterService";
import { schoolToday } from "../../utils/schoolDate";
import { ErrorLine, ReportTable, RangePicker } from "./reportKit";
import { useReport, rangeFor, inr, num, fmtDate, muted, card } from "./reportUtils";
import TallyLedgersDrawer from "./TallyLedgersDrawer";

const KINDS = [
  { id: "sales",    label: "Fee invoices" },
  { id: "receipts", label: "Fee receipts" },
  { id: "expenses", label: "Approved expenses" },
  { id: "refunds",  label: "Paid refunds" },
  { id: "payroll",  label: "Payroll" },
];

/** Indian financial year (1 April – 31 March) holding `today`, or the one before. */
function financialYear(previous = false, today = schoolToday()) {
  const [y, m] = today.split("-").map(Number);
  const start = (m >= 4 ? y : y - 1) - (previous ? 1 : 0);
  return previous
    ? { from: `${start}-04-01`, to: `${start + 1}-03-31` }
    : { from: `${start}-04-01`, to: today };
}

const typeTotal = (t, type) => t?.byType.find(b => b.type === type);
const count = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;

export default function TallyReport() {
  const { show: toast } = useToast();
  const [range, setRange] = useState({ preset: "last", ...rangeFor("last") });
  const [kinds, setKinds] = useState(KINDS.map(k => k.id));
  const [busy, setBusy] = useState("");
  const [ledgersOpen, setLedgersOpen] = useState(false);

  const params = { from: range.from, to: range.to, kinds: kinds.join(",") };
  const { data, error, loading, reload } = useReport("tally", params);
  const t = data?.totals;
  const empty = !data?.vouchers?.length;

  const toggleKind = id => setKinds(list => {
    const next = list.includes(id) ? list.filter(k => k !== id) : [...list, id];
    return next.length ? KINDS.map(k => k.id).filter(k => next.includes(k)) : list; // keep at least one
  });

  async function get(which) {
    setBusy(which);
    try {
      if (which === "csv") await reportCenterService.download("tally", "entries", params);
      else await reportCenterService.downloadTally(which, params);
    } catch (e) { toast(await reportError(e, "Could not download the file."), "error"); }
    finally { setBusy(""); }
  }

  const fy = financialYear(false), lastFy = financialYear(true);
  const fyBtn = (id, label, r) => (
    <Button size="sm" variant={range.preset === id ? "primary" : "outline"} onClick={() => setRange({ preset: id, ...r })}>{label}</Button>
  );

  const sales = typeTotal(t, "Sales"), receipts = typeTotal(t, "Receipt"), payments = typeTotal(t, "Payment"), journals = typeTotal(t, "Journal");

  return (
    <div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <RangePicker value={range} onChange={setRange} />
        {fyBtn("fy", "This financial year", fy)}
        {fyBtn("lastfy", "Last financial year", lastFy)}
      </div>
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }} role="group" aria-label="What to export">
        {KINDS.map(k => (
          <label key={k.id} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--yd-charcoal)", cursor: "pointer" }}>
            <input type="checkbox" checked={kinds.includes(k.id)} onChange={() => toggleKind(k.id)} />
            {k.label}
          </label>
        ))}
        <span style={{ flex: 1 }} />
        <Button size="sm" variant="outline" leftIcon={<Settings2 size={14} />} onClick={() => setLedgersOpen(true)}>Ledger names</Button>
      </div>

      <ErrorLine error={error} onRetry={reload} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Sales (fee invoices)" value={t ? inr(sales?.amount || 0) : "—"} loading={loading} comparison={t ? count(sales?.count || 0, "voucher", "vouchers") : undefined} />
        <KpiCard label="Receipts" value={t ? inr(receipts?.amount || 0) : "—"} loading={loading} comparison={t ? count(receipts?.count || 0, "voucher", "vouchers") : undefined} />
        <KpiCard label="Payments" value={t ? inr(payments?.amount || 0) : "—"} loading={loading} comparison={t ? count(payments?.count || 0, "expense or refund", "expenses and refunds") : undefined} />
        <KpiCard label="Payroll journals" value={t ? inr(journals?.amount || 0) : "—"} loading={loading} comparison={t ? count(journals?.count || 0, "month", "months") : undefined} />
      </KpiRow>
      <div style={{ height: 16 }} />

      <section style={{ ...card, padding: "14px 16px", marginBottom: 16 }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <h3 style={{ margin: "0 12px 0 0", fontSize: 15, fontWeight: 650, color: "var(--yd-charcoal)" }}>Download for Tally</h3>
          <Button size="sm" variant="outline" leftIcon={<Download size={14} />} onClick={() => get("masters")} disabled={!!busy || empty}>
            {busy === "masters" ? "Preparing…" : "1 · Ledger masters (XML)"}
          </Button>
          <Button size="sm" variant="primary" leftIcon={<Download size={14} />} onClick={() => get("xml")} disabled={!!busy || empty}>
            {busy === "xml" ? "Preparing…" : "2 · Vouchers (XML)"}
          </Button>
          <Button size="sm" variant="outline" leftIcon={<Download size={14} />} onClick={() => get("csv")} disabled={!!busy || empty}>
            {busy === "csv" ? "Preparing…" : "Day book (CSV)"}
          </Button>
        </div>
        <p style={{ ...muted, margin: "10px 0 0", lineHeight: 1.5 }}>
          In Tally Prime open the school's company, then <b>Import → Masters</b> with the ledger file, then <b>Import → Transactions</b> with the vouchers file
          (Tally ERP 9: Gateway of Tally → Import Data). Ledgers that already exist are reported and skipped. Import each period only once:
          importing the same vouchers again adds them a second time.
          {data?.companyName ? <> Files are addressed to the company <b>{data.companyName}</b>.</> : " Set the Tally company name under Ledger names to have the file checked against it."}
        </p>
      </section>

      {data?.issues?.length > 0 && (
        <div style={{ ...card, padding: "10px 14px", marginBottom: 16, borderColor: "var(--yd-warning-border, var(--yd-border))" }} role="status">
          {data.issues.map((m, i) => (
            <p key={i} style={{ ...muted, margin: i ? "6px 0 0" : 0, display: "flex", gap: 8 }}>
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2, color: "var(--yd-warning, #b7791f)" }} aria-hidden /> {m}
            </p>
          ))}
        </div>
      )}

      {data && (
        <ReportTable
          title="Vouchers"
          subtitle={`${fmtDate(data.from)} – ${fmtDate(data.to)} · ${data.partyMode === "single" ? "one Fee Receivable ledger for all children" : "one ledger per child"} · payroll is dated the last day of its month`}
          download={{ section: "tally", table: "vouchers", params }}
          rows={data.vouchers}
          rowKey={r => `${r.type}-${r.id}`}
          empty="No invoices, receipts, expenses, refunds or payroll in this period."
          columns={[
            { key: "date", label: "Date", render: r => <span style={{ whiteSpace: "nowrap" }}>{fmtDate(r.date)}</span> },
            { key: "type", label: "Type" },
            { key: "number", label: "Voucher no." },
            { key: "party", label: "Party / ledger", render: r => r.party || r.entries[0]?.ledger },
            { key: "amount", label: "Amount", align: "right", render: r => inr(r.amount) },
            { key: "narration", label: "Narration", render: r => <span style={{ ...muted, fontSize: 12 }}>{r.narration}</span> },
          ]}
        />
      )}

      {ledgersOpen && (
        <TallyLedgersDrawer
          onClose={() => setLedgersOpen(false)}
          onSaved={() => { setLedgersOpen(false); reload(); }}
        />
      )}
    </div>
  );
}
