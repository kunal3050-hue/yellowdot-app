/**
 * ProfitTab.jsx — the month's profit and the last 12 months.
 *   Income   = fee payments recorded in Billing (reversed ones left out)
 *   Expenses = approved expenses
 *   Payroll  = gross pay of processed or locked payroll runs
 * Read-only: nothing here changes Billing or Payroll.
 */
import { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button, KpiRow, KpiCard, BarChart, useToast } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import expenseService, { expenseError } from "../../services/expenseService";
import { ErrorLine, MonthPicker } from "../reportCenter/reportKit";
import { card, muted, th, td, inr, num, pct, fmtMonth } from "../reportCenter/reportUtils";

const MODE_LABEL = { cash: "Cash", upi: "UPI", bank: "Bank transfer", card: "Card", cheque: "Cheque", online: "Online" };
const money = v => (v < 0 ? `−${inr(-v)}` : inr(v));

export default function ProfitTab({ meta }) {
  const { show: toast } = useToast();
  const [month, setMonth] = useState(schoolToday().slice(0, 7));
  const [data, setData] = useState(null);
  const [trend, setTrend] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    setData(null);
    try {
      const [p, t] = await Promise.all([expenseService.profit(month), expenseService.trend(month, 12)]);
      setData(p);
      setTrend(t);
    } catch (e) {
      setError(await expenseError(e, "Could not work out the profit."));
    }
  }, [month]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  async function onDownload() {
    try { await expenseService.downloadProfit(month, 12); }
    catch (e) { toast(await expenseError(e, "Could not download the file."), "error"); }
  }

  const loading = !data && !error;
  const loss = data && data.profit < 0;

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 16 }}>
        <MonthPicker value={month} onChange={setMonth} />
        <div style={{ flex: 1 }} />
        {meta.can?.export && <Button variant="outline" leftIcon={<Download size={14} />} onClick={onDownload} disabled={!trend}>Download 12 months (CSV)</Button>}
      </div>
      <ErrorLine error={error} onRetry={load} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Fee income" value={data ? inr(data.income) : "—"} loading={loading}
          comparison={data ? (data.refunds > 0
            ? `${inr(data.feesCollected)} collected − ${inr(data.refunds)} refunded`
            : `${num(data.paymentsCount)} payments in Billing`) : undefined} />
        <KpiCard label="Expenses" value={data ? inr(data.expenses) : "—"} loading={loading}
          comparison={data ? `${num(data.expensesCount)} approved` : undefined} />
        <KpiCard label="Payroll" value={data ? inr(data.payroll) : "—"} loading={loading}
          comparison={data ? (data.payrollRuns.length ? "Gross pay, processed run" : "No processed payroll run yet") : undefined} />
        <KpiCard label={loss ? "Loss" : "Profit"} value={data ? money(data.profit) : "—"} loading={loading}
          comparison={data ? (data.margin === null ? "No fee income this month" : `${pct(data.margin)} of fee income`) : undefined} />
      </KpiRow>

      {data?.pendingExpenses?.count > 0 && (
        <p style={{ ...muted, margin: "10px 0 0" }}>
          {num(data.pendingExpenses.count)} {data.pendingExpenses.count === 1 ? "expense" : "expenses"} ({inr(data.pendingExpenses.total)}) waiting for approval
          {" "}{data.pendingExpenses.count === 1 ? "is" : "are"} not counted yet.
        </p>
      )}

      <div style={{ margin: "16px 0" }}>
        <BarChart
          // Plotted in ₹ thousands: the chart's value axis is too narrow for "₹1,20,000".
          title="Last 12 months" subtitle={trend ? `${fmtMonth(trend.from)} to ${fmtMonth(trend.to)}, in ₹ thousands` : undefined}
          loading={!trend && !error} height={280} valueFormatter={v => money(Math.round(v * 1000 * 100) / 100)}
          data={trend ? trend.months.map(m => ({ month: fmtMonth(m.month), income: m.income / 1000, costs: m.costs / 1000, profit: m.profit / 1000 })) : []}
          xKey="month"
          series={[{ key: "income", label: "Fee income" }, { key: "costs", label: "Expenses + payroll" }, { key: "profit", label: "Profit" }]}
        />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(380px, 1fr))", gap: 16, marginBottom: 16 }}>
        <MiniTable title={`Expenses in ${fmtMonth(month)}`} empty="No approved expenses this month."
          rows={(data?.expensesByCategory || []).map(c => [c.label, `${num(c.count)}`, inr(c.total)])}
          head={["Category", "Count", "Amount"]} />
        <MiniTable title={`Fee income in ${fmtMonth(month)}`} empty="No fee payments recorded in Billing this month."
          rows={(data?.incomeByMode || []).map(m => [MODE_LABEL[m.mode] || m.mode, `${num(m.count)}`, inr(m.total)])}
          head={["Paid by", "Payments", "Amount"]} />
      </div>

      {trend && (
        <section style={{ ...card, marginBottom: 16 }}>
          <header style={{ padding: "12px 14px", borderBottom: "1px solid var(--yd-border)" }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 650, color: "var(--yd-charcoal)" }}>Month by month</h3>
          </header>
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ color: "var(--yd-text-muted)", fontSize: 12 }}>
                  {["Month", "Fee income", "Expenses", "Payroll", "Profit", "Margin"].map((h, i) => (
                    <th key={h} style={{ ...th, textAlign: i ? "right" : "left" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...trend.months].reverse().map(m => (
                  <tr key={m.month} style={{ borderTop: "1px solid var(--yd-border)", fontWeight: m.month === month ? 650 : 400 }}>
                    <td style={td}>{fmtMonth(m.month)}</td>
                    <Num v={inr(m.income)} /><Num v={inr(m.expenses)} /><Num v={inr(m.payroll)} />
                    <Num v={money(m.profit)} color={m.profit < 0 ? "var(--yd-danger)" : undefined} />
                    <Num v={m.margin === null ? "—" : pct(m.margin)} />
                  </tr>
                ))}
                <tr style={{ borderTop: "2px solid var(--yd-border)", fontWeight: 700 }}>
                  <td style={td}>12 months</td>
                  <Num v={inr(trend.totals.income)} /><Num v={inr(trend.totals.expenses)} /><Num v={inr(trend.totals.payroll)} />
                  <Num v={money(trend.totals.profit)} color={trend.totals.profit < 0 ? "var(--yd-danger)" : undefined} />
                  <Num v={trend.totals.margin === null ? "—" : pct(trend.totals.margin)} />
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p style={muted}>Fee income comes from payments recorded in Billing & Payments, and payroll from processed runs in Payroll. Change them there.</p>
    </div>
  );
}

function Num({ v, color }) {
  return <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", color }}>{v}</td>;
}

function MiniTable({ title, head, rows, empty }) {
  return (
    <section style={card}>
      <header style={{ padding: "12px 14px", borderBottom: "1px solid var(--yd-border)" }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 650, color: "var(--yd-charcoal)" }}>{title}</h3>
      </header>
      {!rows.length ? <p style={{ ...muted, padding: "18px 14px", margin: 0 }}>{empty}</p> : (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12 }}>
            {head.map((h, i) => <th key={h} style={{ ...th, textAlign: i ? "right" : "left" }}>{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r[0]} style={{ borderTop: "1px solid var(--yd-border)" }}>
                <td style={td}>{r[0]}</td><Num v={r[1]} /><Num v={r[2]} />
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
