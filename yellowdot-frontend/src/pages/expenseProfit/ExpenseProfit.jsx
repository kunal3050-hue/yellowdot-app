/**
 * ExpenseProfit.jsx — Expense & Profit (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * Two tabs:
 *   Expenses — add the school's expenses with a receipt; each waits for an
 *              owner or admin to approve it, and only approved ones count.
 *   Profit   — the month's fee income (from Billing) minus approved expenses
 *              and payroll (from Payroll), and the last 12 months.
 *
 * Desktop only, like Report Center: no phone surface links here (no
 * surfaces.care; the Control Center card is desktopOnly) and on a
 * phone-sized screen the page asks for a computer.
 *
 * URL: ?tab=expenses|profit
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Monitor } from "lucide-react";
import { PageShell, PageHeader, Tabs } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import expenseService, { expenseError } from "../../services/expenseService";
import { ErrorLine } from "../reportCenter/reportKit";
import { muted } from "../reportCenter/reportUtils";
import ExpensesTab from "./ExpensesTab";
import ProfitTab from "./ProfitTab";

const TABS = [
  { id: "expenses", label: "Expenses" },
  { id: "profit",   label: "Profit" },
];

export default function ExpenseProfit() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <ExpenseProfitDesktop />;
}

function UseAComputer() {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
      <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
      <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open Expense &amp; Profit on a computer</h1>
      <p style={muted}>
        Expense &amp; Profit has wide tables, receipts and downloads, so it is only available on a laptop or
        desktop. Sign in there with the same account.
      </p>
    </div>
  );
}

function ExpenseProfitDesktop() {
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setError("");
    try { setMeta(await expenseService.meta()); }
    catch (e) { setError(await expenseError(e, "Could not open Expense & Profit.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const tab = TABS.find(t => t.id === params.get("tab"))?.id || "expenses";
  const header = (
    <PageHeader
      title="Expense & Profit"
      subtitle="The school's expenses, and what is left after fees, expenses and salaries"
      onRefresh={() => { load(); setRefreshKey(k => k + 1); }}
    />
  );

  return (
    <PageShell header={header}>
      <ErrorLine error={error} onRetry={load} />
      {!meta && !error && <p style={muted}>Loading…</p>}
      {meta && (
        <>
          <div style={{ marginBottom: 16 }}>
            <Tabs
              tabs={TABS}
              activeTab={tab}
              onChange={id => setParams(p => { const n = new URLSearchParams(p); n.set("tab", id); return n; }, { replace: true })}
            />
          </div>
          {tab === "expenses"
            ? <ExpensesTab key={`e${refreshKey}`} meta={meta} />
            : <ProfitTab key={`p${refreshKey}`} meta={meta} />}
        </>
      )}
    </PageShell>
  );
}
